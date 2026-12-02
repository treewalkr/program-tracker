import { describe, expect, test } from "bun:test";
import { DEFAULT_DELOAD, type WeekEdit } from "@pt/shared";
import type { PrescribedSetDto, ProgramDto } from "./api/types";
import { copyNotice, copyTargetLabel, currentWeekIndex, directiveLine, weekPlanFigures, endedNote, forwardNotice, weekSpan, matchNotice, isUniform, parseRange, patchAll, programSubline, sameProgramDoc, setMode, snapshot, weekLine, weekRangeLabel, weekTabDates, withMode, withSetCount } from "./programEdit";

const set = (o: Partial<PrescribedSetDto> = {}): PrescribedSetDto => ({
  setNumber: 1,
  type: "working",
  reps: 5,
  amrap: false,
  targetRpe: 8,
  restSeconds: 180,
  ...o,
});

describe("isUniform", () => {
  test("ignores set numbers", () => {
    expect(isUniform([set(), set({ setNumber: 2 })])).toBe(true);
  });
  test("ignores null vs missing load", () => {
    expect(isUniform([set({ targetWeightKg: null }), set({ setNumber: 2 })])).toBe(true);
  });
  test("differs on RPE", () => {
    expect(isUniform([set(), set({ setNumber: 2, targetRpe: 9 })])).toBe(false);
  });
});

describe("withSetCount", () => {
  test("grows by copying the last set and renumbers", () => {
    const r = withSetCount([set({ reps: 3 })], 3);
    expect(r.map((s) => [s.setNumber, s.reps])).toEqual([[1, 3], [2, 3], [3, 3]]);
  });
  test("shrinks from the end and clamps to 1", () => {
    expect(withSetCount([set(), set({ setNumber: 2 })], 0)).toHaveLength(1);
  });
});

describe("modes", () => {
  test("timed drops reps and keeps rest", () => {
    const r = withMode(set({ repsMin: 3 }), "timed");
    expect(setMode(r)).toBe("timed");
    expect(r).toMatchObject({ reps: 0, durationSeconds: 30, restSeconds: 180, repsMin: undefined });
  });
  test("back to reps restores a rep count", () => {
    const r = withMode(withMode(set(), "max"), "reps");
    expect(setMode(r)).toBe("reps");
    expect(r.reps).toBe(8);
  });
});

test("patchAll applies to every set", () => {
  expect(patchAll([set(), set({ setNumber: 2 })], (s) => ({ ...s, targetRpe: 7 })).map((s) => s.targetRpe)).toEqual([7, 7]);
});

test("parseRange reads single values and ranges", () => {
  expect(parseRange("8")).toEqual({ min: null, max: 8 });
  expect(parseRange("10-6")).toEqual({ min: 6, max: 10 });
  expect(parseRange("7–8")).toEqual({ min: 7, max: 8 });
  expect(parseRange("abc")).toBeNull();
});

test("subline never says draft", () => {
  const p = { version: 1, aiAssisted: true, createdFromProgramId: null } as unknown as ProgramDto;
  expect(programSubline(p, null)).toBe("v1 · AI-assisted");
});

test("a copy or an example isn't AI-assisted: the subline keys off aiAssisted, not createdFromProgramId", () => {
  const copy = { version: 1, aiAssisted: false, createdFromProgramId: "pg-old" } as unknown as ProgramDto;
  expect(programSubline(copy, null)).toBe("v1");
  const built = { version: 2, aiAssisted: true, createdFromProgramId: "pg-old" } as unknown as ProgramDto;
  expect(programSubline(built, null)).toBe("v2 · AI-assisted · built on the previous block");
});

import { loadCell, restIssue, rpeCell, rpeIssue, withLoad, withRir, withRpe, withTempo } from "./programEdit";

describe("prescription cells (F22)", () => {
  test("load takes kg or a %1RM; one replaces the other", () => {
    expect(withLoad(set({ targetWeightKg: 100 }), "75%")).toMatchObject({ percent1rm: 75, targetWeightKg: undefined });
    expect(withLoad(set({ percent1rm: 75 }), "102.5")).toMatchObject({ targetWeightKg: 102.5, percent1rm: undefined });
    expect(withLoad(set({ targetWeightKg: 100 }), "")).toMatchObject({ targetWeightKg: null, percent1rm: undefined });
    expect(withLoad(set({ targetWeightKg: 100 }), "abc").targetWeightKg).toBe(100);
    expect([loadCell(set({ percent1rm: 75 })), loadCell(set({ targetWeightKg: 80 })), loadCell(set())]).toEqual(["75%", "80", ""]);
  });

  test("RPE takes a single value or a range; on AMRAP it is the stop RPE", () => {
    expect(withRpe(set(), "7-8", "reps")).toMatchObject({ targetRpeMin: 7, targetRpe: 8 });
    expect(withRpe(set({ targetRpeMin: 7, targetRpe: 8 }), "9", "reps")).toMatchObject({ targetRpe: 9, targetRpeMin: undefined });
    expect(withRpe(set({ amrap: true, reps: 0 }), "9", "max")).toMatchObject({ stopRpe: 9, targetRpe: undefined });
    expect(rpeCell(set({ targetRpeMin: 7, targetRpe: 8 }), "reps")).toBe("7–8");
    expect(rpeCell(set({ amrap: true, reps: 0, stopRpe: 9 }), "max")).toBe("9");
  });

  test("switching to Max moves the RPE to the stop; switching back restores it", () => {
    const max = withMode(set({ targetRpe: 9 }), "max");
    expect([max.stopRpe, max.targetRpe]).toEqual([9, undefined]);
    const back = withMode(max, "reps");
    expect([back.targetRpe, back.stopRpe]).toEqual([9, undefined]);
  });

  test("tempo uppercases and drops invalid input; RIR clamps to 0–10", () => {
    expect(withTempo(set(), "3-1-x-0").tempo).toBe("3-1-X-0");
    expect(withTempo(set({ tempo: "31X0" }), "slow").tempo).toBe("31X0");
    expect(withTempo(set({ tempo: "31X0" }), "").tempo).toBeUndefined();
    expect(withRir(set(), "2").targetRir).toBe(2);
    expect(withRir(set({ targetRir: 2 }), "").targetRir).toBeUndefined();
    expect(withRir(set(), "14").targetRir).toBe(10);
  });
});

describe("snapshot", () => {
  test("ignores key order, so a saved program read back from jsonb is not dirty (F31)", () => {
    const edited = { weeks: [], phasing: { plannedWeeks: 2, phase: "acc", nextPhase: null, weeks: [{ week: 2, directive: "+volume" as const, target: { metric: "overall_volume" as const, deltaPercent: 6 } }] } };
    const fromDb = { weeks: [], phasing: { nextPhase: null, phase: "acc", plannedWeeks: 2, weeks: [{ week: 2, target: { deltaPercent: 6, metric: "overall_volume" as const }, directive: "+volume" as const }] } };
    expect(snapshot(edited)).toBe(snapshot(fromDb));
  });

  test("still sees a real change", () => {
    const a = { weeks: [], phasing: { plannedWeeks: 2, phase: "acc" } };
    expect(snapshot(a)).not.toBe(snapshot({ ...a, phasing: { ...a.phasing, phase: "int" } }));
  });
});

describe("sameProgramDoc", () => {
  const doc = (reps = 5) => ({
    weeks: [
      {
        week: 1,
        sessions: [
          {
            id: "s1",
            name: "Session 1",
            seq: 1,
            weekday: 1,
            order: 0,
            kind: "exercises" as const,
            cardio: null,
            exercises: [
              {
                id: "e1",
                exerciseId: "ex-squat",
                exerciseName: "Back Squat",
                order: 0,
                prescribedSets: [{ setNumber: 1, type: "working" as const, reps, amrap: false, targetRpe: 8 }],
              },
            ],
          },
        ],
      },
    ],
    phasing: null,
  });

  test("the server's copy of what we sent is the same doc", () => {
    expect(sameProgramDoc(doc(6), doc(6))).toBe(true);
  });

  test("ignores key order and the names the read adds back", () => {
    const sent = doc(6);
    const s = sent.weeks[0].sessions[0];
    const e = s.exercises[0];
    const stored = {
      phasing: null,
      weeks: [{ sessions: [{ ...s, exercises: [{ prescribedSets: e.prescribedSets, order: 0, exerciseId: e.exerciseId, id: e.id }] }], week: 1 }],
    };
    expect(sameProgramDoc(stored, sent)).toBe(true);
  });

  test("a changed rep count is a different doc", () => {
    expect(sameProgramDoc(doc(5), doc(6))).toBe(false);
  });

  test("a changed phasing is a different doc", () => {
    expect(sameProgramDoc(doc(6), { ...doc(6), phasing: { plannedWeeks: 1, phase: "acc" } } as never)).toBe(false);
  });
});

describe("copy this week to…", () => {
  test("menu rows list the weeks each group target covers", () => {
    expect(copyTargetLabel({ kind: "letter", letter: "B", weeks: [4, 6] })).toEqual({ label: "Every B week", hint: "W4, W6" });
    expect(copyTargetLabel({ kind: "all", weeks: [1, 3] })).toEqual({ label: "Every week", hint: "W1, W3" });
    expect(copyTargetLabel({ kind: "week", weeks: [5] })).toEqual({ label: "Week 5" });
  });

  test("notice names the copied weeks and the logged weeks it kept", () => {
    expect(copyNotice(2, [4, 6], [])).toBe("Copied W2 to W4, W6.");
    expect(copyNotice(2, [1, 3, 4], [1])).toBe("Copied W2 to W3, W4. W1 kept: has logs.");
    expect(copyNotice(2, [1, 3], [1, 3])).toBe("Nothing copied. W1, W3 kept: have logs.");
  });
});

describe("matchNotice", () => {
  test("names the letter and the weeks kept", () => {
    expect(matchNotice("A", { logged: [], deload: [] })).toBe("Every week now follows Week A.");
    expect(matchNotice("B", { logged: [1, 3], deload: [6] })).toBe("Every week now follows Week B. W1, W3 kept: have logs. W6 kept: deload week.");
  });
});

describe("weekTabDates", () => {
  const prog = (o: Partial<{ status: string; activatedAt: string | null }> = {}) => ({
    id: "p1",
    status: "active",
    activatedAt: "2026-11-10T09:00:00Z",
    createdAt: "2026-11-01T00:00:00Z",
    weeks: [1, 2, 3, 4].map((week) => ({ week })),
    ...o,
  });

  test("dates each week from the anchor and marks the current one", () => {
    const d = weekTabDates(prog(), [], "2026-11-19")!;
    expect(d.map((w) => [w.week, w.start, w.end, w.state])).toEqual([
      [1, "2026-11-10", "2026-11-16", "past"],
      [2, "2026-11-17", "2026-11-23", "now"],
      [3, "2026-11-24", "2026-11-30", "upcoming"],
      [4, "2026-12-01", "2026-12-07", "upcoming"],
    ]);
    expect(currentWeekIndex(d)).toBe(1);
  });

  test("a log before activation moves the anchor (same buckets as the logs)", () => {
    const d = weekTabDates(prog(), [{ programId: "p1", date: "2026-11-08" }, { programId: "other", date: "2026-11-01" }], "2026-11-19")!;
    expect(d[0].start).toBe("2026-11-08");
    expect(d[1].state).toBe("now");
  });

  test("drafts have no dates and open on week 1", () => {
    expect(weekTabDates(prog({ status: "draft", activatedAt: null }), [], "2026-11-19")).toBeNull();
    expect(currentWeekIndex(null)).toBe(0);
  });

  test("after the block every week is past and the page opens on the last", () => {
    const d = weekTabDates(prog({ status: "archived" }), [], "2027-02-01")!;
    expect(d.every((w) => w.state === "past")).toBe(true);
    expect(currentWeekIndex(d)).toBe(3);
    expect(weekLine(d)).toBe("Week 1 started Tue 10 Nov · ended");
  });

  test("an archived block marks no week now; the week under way stopped and later weeks never came", () => {
    // Today sits inside W2's window, but the block is archived.
    const d = weekTabDates(prog({ status: "archived" }), [], "2026-11-19")!;
    expect(d.map((w) => w.state)).toEqual(["past", "past", "upcoming", "upcoming"]);
    expect(d[1].stopped).toBe(true);
    expect(weekLine(d)).toBe("Week 1 started Tue 10 Nov · ended");
    expect(endedNote(d, 1, "Ann Lee")).toBe("W1 ended 16 Nov — the block has ended.");
    expect(endedNote(d, 2, "Ann Lee")).toBe("W2 was under way when the block was archived.");
    expect(currentWeekIndex(d)).toBe(1);
  });

  test("labels", () => {
    const d = weekTabDates(prog(), [], "2026-11-19")!;
    expect(weekRangeLabel(d[1].start, d[1].end)).toBe("17–23 Nov");
    expect(weekRangeLabel(d[2].start, d[2].end)).toBe("24–30 Nov");
    expect(weekRangeLabel(d[3].start, d[3].end)).toBe("1–7 Dec");
    expect(weekRangeLabel("2026-11-28", "2026-12-04")).toBe("28 Nov–4 Dec");
    expect(weekLine(d)).toBe("Week 1 started Tue 10 Nov · now W2");
    expect(endedNote(d, 1, "Ann Lee")).toBe("W1 ended 16 Nov — Ann is in W2.");
    expect(endedNote(d, 2, "Ann Lee")).toBeNull();
    expect(endedNote(d, 1, null)).toBe("W1 ended 16 Nov — The member is in W2.");
  });

  test("a block that hasn't started yet", () => {
    const d = weekTabDates(prog({ activatedAt: "2026-11-23T00:00:00Z" }), [], "2026-11-19")!;
    expect(d.every((w) => w.state === "upcoming")).toBe(true);
    expect(currentWeekIndex(d)).toBe(0);
    expect(weekLine(d)).toBe("Week 1 starts Mon 23 Nov");
  });

  test("programSubline carries the week line", () => {
    const p = { version: 2, aiAssisted: false, createdFromProgramId: null } as unknown as ProgramDto;
    expect(programSubline(p, null, "Week 1 started Tue 10 Nov · now W2")).toBe("v2 · Week 1 started Tue 10 Nov · now W2");
  });
});

describe("forwardNotice", () => {
  test("a block move reads as one line", () => {
    const move = { kind: "blockExercise" as const, ref: { key: "exercises:1", exerciseId: "x", occurrence: 0 }, name: "Band pull-apart", to: "prep" as const };
    expect(forwardNotice([move], { changed: [3], skipped: [] })).toBe("Moved Band pull-apart → movement prep in W3");
  });
  const add = { kind: "addSession", key: "exercises:3", session: { name: "Home" } } as unknown as WeekEdit;
  const rm = { kind: "removeExercise", ref: { key: "exercises:1", exerciseId: "b", occurrence: 0 }, name: "Bench" } as WeekEdit;
  test("what went where, and which weeks were kept", () => {
    expect(forwardNotice([add], { changed: [3, 4, 5, 6], skipped: [] })).toBe("Added Home to W3–W6");
    expect(forwardNotice([rm], { changed: [4, 5, 6], skipped: [{ week: 3, reason: "logged", edit: rm }] })).toBe("Removed Bench from W4–W6 · W3 kept: has logs");
    expect(forwardNotice([add, rm], { changed: [3, 5], skipped: [] })).toBe("Added Home to W3, W5 (+1 more change)");
    expect(forwardNotice([rm], { changed: [], skipped: [{ week: 3, reason: "logged", edit: rm }] })).toBe("No later week changed · W3 kept: has logs");
    expect(forwardNotice([add], { changed: [], skipped: [] })).toBeNull();
    expect(forwardNotice([], { changed: [3], skipped: [] })).toBeNull();
  });
  test("weekSpan", () => {
    expect(weekSpan([3])).toBe("W3");
    expect(weekSpan([3, 4])).toBe("W3, W4");
    expect(weekSpan([4, 3, 5])).toBe("W3–W5");
  });
});

describe("cell issues", () => {
  test("rpeIssue: blank and 1–10 values or ranges pass; junk and out-of-range don't", () => {
    for (const ok of ["", " ", "8", "7–8", "6.5-7"]) expect(rpeIssue(ok)).toBeNull();
    for (const bad of ["abc", "11", "0", "7-12"]) expect(rpeIssue(bad)).toBe("RPE must be 1–10, or a range like 7–8");
  });
  test("restIssue: blank and 0–600 whole seconds pass", () => {
    expect(restIssue(undefined)).toBeNull();
    expect(restIssue(0)).toBeNull();
    expect(restIssue(600)).toBeNull();
    expect(restIssue(-30)).toBe("Rest can't be negative");
    expect(restIssue(601)).toBe("Rest can't be over 600 s");
    expect(restIssue(12.5)).toBe("Rest must be whole seconds");
  });
});

describe("the program panel's week plan line", () => {
  test("a directive reads as what the week does; a deload reads the member's rule", () => {
    expect(directiveLine("+intensity", DEFAULT_DELOAD)).toBe("More load on the main lifts, reps come down");
    expect(directiveLine("deload", { ...DEFAULT_DELOAD, setsKeptPercent: 50 })).toMatch(/^Half the sets per exercise/);
  });

  test("its figures: the target, the rule from the week before and the note", () => {
    expect(
      weekPlanFigures({ week: 3, directive: "+intensity", target: { metric: "intensity", deltaPercent: 3 }, progression: { kind: "percent", amount: 2.5 }, note: "Travel" }),
    ).toBe("Target load +3% · Rule +2.5% 1RM on week 2 · “Travel”");
    expect(weekPlanFigures({ week: 4, directive: "deload", target: { metric: "overall_volume", deltaPercent: -40 } })).toBe("Target volume −40%");
    expect(weekPlanFigures({ week: 1, directive: "base", progression: { kind: "kg", amount: 2.5 } })).toBe("");
  });
});
