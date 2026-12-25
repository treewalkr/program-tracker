import { describe, expect, test } from "bun:test";
import type { PortalSession } from "@pt/shared";
import { EMPTY_READINESS, setFlagNote, toggleFlag } from "$lib/logFlags";
import { setSkipReason, skipExercise, unskipExercise, withExtraSet, withoutExtra } from "$lib/logSheet";
import { buildPortalLog, cachedLastWeekSession, cachedSession, cachedWeekDto, cardioFormOf, defaultLogDate, draftWrite, extraRow, formOfSession, parsePortalDraft, portalDraftKey, portalWeekCacheJson, portalWeekDtoCacheJson, portalDraftJson, readPortalDraft, rowsOfSession, sameForm, saveSummary, setLoad, setsMissingKg, touchedExercises, type PortalLogForm, type PortalRow } from "./logForm";
import * as logForm from "./logForm";

const exerciseSession: PortalSession = {
  id: "ps1", name: "Lower", kind: "exercises", seq: 1, weekday: 1, order: 0, cardio: null, log: null,
  exercises: [
    {
      id: "pe1", exerciseId: "ex-squat", exerciseName: "Back Squat", order: 0,
      prescribedSets: [
        { setNumber: 1, type: "working", reps: 8, repsMin: 6, amrap: false, targetWeightKg: 100, targetRpe: 8 },
        { setNumber: 2, type: "working", reps: 8, repsMin: 6, amrap: false, targetWeightKg: 100, targetRpe: 8 },
      ],
    },
    { id: "pe2", exerciseId: "ex-plank", exerciseName: "Plank", order: 1, prescribedSets: [{ setNumber: 1, type: "working", reps: 0, amrap: false, durationSeconds: 45, targetWeightKg: null }] },
  ],
};
const cardio: PortalSession = { ...exerciseSession, id: "ps2", kind: "cardio", exercises: [], cardio: { modality: "Run", durationMin: 30, hrZone: 2 } };

const form = (s: PortalSession, over: Partial<PortalLogForm> = {}): PortalLogForm => ({
  rows: rowsOfSession(s), cardio: cardioFormOf(s.cardio), readiness: { ...EMPTY_READINESS }, notes: "", date: "2026-11-16", flags: {}, ...over,
});

const noTarget: PortalSession = {
  ...exerciseSession,
  id: "ps3",
  exercises: [
    {
      id: "pe3", exerciseId: "ex-pulldown", exerciseName: "Lat Pulldown", order: 0,
      prescribedSets: [
        { setNumber: 1, type: "working", reps: 10, amrap: false, targetWeightKg: null, lastWeightKg: 55 },
        { setNumber: 2, type: "working", reps: 10, amrap: false, targetWeightKg: null, lastWeightKg: null },
      ],
    },
    { id: "pe4", exerciseId: "ex-chin", exerciseName: "Chin-up", order: 1, bodyweight: true, prescribedSets: [{ setNumber: 1, type: "working", reps: 6, amrap: false, targetWeightKg: null }] },
  ],
};

describe("portal log form", () => {
  test("no target kg: prefills the client's last load; never on a bodyweight move", () => {
    const rows = rowsOfSession(noTarget);
    expect(rows.map((r) => [r.key, r.weight])).toEqual([
      ["pe3:1", 55],
      ["pe3:2", ""],
      ["pe4:1", ""],
    ]);
  });

  test("a weighted set with no kg can't be saved; bodyweight and timed sets can", () => {
    expect(buildPortalLog(noTarget, form(noTarget), false)).toEqual({ error: "kg", sets: 1, programExerciseId: "pe3" });
    const f = form(noTarget);
    f.rows[1].weight = 0;
    expect(buildPortalLog(noTarget, f, false)).toMatchObject({ sets: 3 });
    // the plank in `exerciseSession` is timed: no kg needed
    expect(buildPortalLog(exerciseSession, form(exerciseSession), false)).toMatchObject({ sets: 3 });
    // …even from an old draft whose rows don't say `timed`
    const old = form(exerciseSession);
    old.rows = old.rows.map(({ timed: _t, ...r }) => r as typeof r & { timed: boolean });
    expect(buildPortalLog(exerciseSession, old, false)).toMatchObject({ sets: 3 });
    // and bodyweight stays exempt at 0 or blank
    const bw = form(noTarget);
    bw.rows[1].weight = 0;
    bw.rows[2].weight = 0;
    expect(buildPortalLog(noTarget, bw, false)).toMatchObject({ sets: 3 });
  });

  test("rows come prefilled as prescribed: range bottom and kg, never RPE; timed sets log their seconds", () => {
    const rows = rowsOfSession(exerciseSession);
    expect(rows.map((r) => [r.key, r.weight, r.reps, r.rpe])).toEqual([
      ["pe1:1", 100, 6, ""],
      ["pe1:2", 100, 6, ""],
      ["pe2:1", "", 45, ""],
    ]);
  });

  test("a one-tap save marks untouched sets as planned and sends no RPE", () => {
    const r = buildPortalLog(exerciseSession, form(exerciseSession), false);
    if (!("input" in r)) throw new Error("expected input");
    expect(r.input.sets.map((s) => [s.setNumber, s.reps, s.rpe, s.asPlanned])).toEqual([
      [1, 6, undefined, true],
      [2, 6, undefined, true],
      [1, 45, undefined, true],
    ]);
    expect(r.input.sets.every((s) => !("rpe" in s) || s.rpe === undefined)).toBe(true);
  });

  test("an edited kg, reps or an RPE the client gave confirms the set", () => {
    const f = form(exerciseSession);
    f.rows[0].rpe = 8.5;
    f.rows[1].weight = 102.5;
    const r = buildPortalLog(exerciseSession, f, false);
    if (!("input" in r)) throw new Error("expected input");
    expect(r.input.sets.map((s) => [s.setNumber, s.rpe, s.asPlanned ?? false])).toEqual([
      [1, 8.5, false],
      [2, undefined, false],
      [1, undefined, true],
    ]);
  });

  test("cardio RPE is never prefilled from the target, and a log needs the client's own", () => {
    const withTarget: PortalSession = { ...cardio, cardio: { modality: "Run", durationMin: 30, targetRpe: 6 } };
    expect(cardioFormOf(withTarget.cardio).rpe).toBeNull();
    expect(buildPortalLog(withTarget, form(withTarget), false)).toEqual({ error: "rpe" });
    const given = form(withTarget);
    given.cardio.rpe = 5;
    const r = buildPortalLog(withTarget, given, false);
    if (!("input" in r)) throw new Error("expected input");
    expect(r.input.cardio?.rpe).toBe(5);
  });

  test("as prescribed is one save; edits go through", () => {
    const f = form(exerciseSession);
    f.rows[1].reps = 5;
    const r = buildPortalLog(exerciseSession, f, false);
    if (!("input" in r)) throw new Error("expected input");
    expect(r.sets).toBe(3);
    expect(r.input.sets.map((s) => [s.programExerciseId, s.weightKg, s.reps, s.rpe])).toEqual([
      ["pe1", 100, 6, undefined],
      ["pe1", 100, 5, undefined],
      ["pe2", undefined, 45, undefined],
    ]);
    expect(r.input).not.toHaveProperty("onDuplicate");
    expect(buildPortalLog(exerciseSession, f, true)).toMatchObject({ input: { onDuplicate: "replace" } });
  });

  test("a set not marked missed needs its reps: never typed, or cleared", () => {
    const toFailure: PortalSession = structuredClone(exerciseSession);
    toFailure.exercises[0].prescribedSets[1] = { setNumber: 2, type: "working", reps: 0, amrap: true, targetWeightKg: 60 };
    // the to-failure set opens blank: the save asks instead of leaving the set out
    const f = form(toFailure);
    expect(f.rows[1].reps).toBe("");
    expect(buildPortalLog(toFailure, f, false)).toEqual({ error: "reps", sets: 1, programExerciseId: "pe1" });
    // cleared reps never go out as the prescribed ones; a cleared hold asks for its seconds
    f.rows[0].reps = null;
    f.rows[2].reps = "";
    expect(buildPortalLog(toFailure, f, false)).toEqual({ error: "reps", sets: 3, programExerciseId: "pe1" });
    expect(logForm.cellIssues(toFailure, f.rows).map((i) => [i.key, i.field, i.timed])).toEqual([["pe1:1", "reps", false], ["pe1:2", "reps", false], ["pe2:1", "reps", true]]);
    // missed says it didn't happen, and a typed zero is an answer
    f.rows[0] = { ...f.rows[0], reps: 6 };
    f.rows[1] = { ...f.rows[1], reps: 0 };
    f.rows[2] = { ...f.rows[2], skipped: true };
    const ok = buildPortalLog(toFailure, f, false);
    if (!("input" in ok)) throw new Error("expected input");
    expect(ok.input.sets.map((s) => [s.setNumber, s.reps])).toEqual([[1, 6], [2, 0]]);
  });

  test("a number out of range is caught before sending, named by set and cell", () => {
    const f = form(exerciseSession);
    f.rows[0].rpe = 75;
    f.rows[1] = { ...f.rows[1], weight: 1000, reps: 201 };
    f.rows[2].reps = 3601;
    expect(buildPortalLog(exerciseSession, f, false)).toEqual({ error: "range", sets: 1, programExerciseId: "pe1" });
    const at = (rows: PortalRow[]) => logForm.cellIssues(exerciseSession, rows).map((i) => [i.key, i.field, i.kind]);
    expect(at(f.rows)).toEqual([["pe1:1", "rpe", "range"], ["pe1:2", "weight", "range"], ["pe1:2", "reps", "range"], ["pe2:1", "reps", "range"]]);
    // the limits themselves pass: 600 kg, 200 reps, an hour on a hold, RPE 1 and 10
    f.rows[0] = { ...f.rows[0], weight: 600, reps: 200, rpe: 10 };
    f.rows[1] = { ...f.rows[1], weight: 0, reps: 0, rpe: 1 };
    f.rows[2].reps = 3600;
    expect(at(f.rows)).toEqual([]);
    f.rows[0].reps = 7.5;
    expect(at(f.rows)).toEqual([["pe1:1", "reps", "whole"]]);
    // a set that didn't happen has nothing to fix
    f.rows[0].skipped = true;
    expect(at(f.rows)).toEqual([]);
  });

  test("an added set with a weight needs its reps; one left blank isn't sent", () => {
    const f = form(exerciseSession);
    const x = extraRow(f.rows[1], 3);
    f.rows = [f.rows[0], f.rows[1], { ...x, weight: 90 }, f.rows[2]];
    expect(buildPortalLog(exerciseSession, f, false)).toEqual({ error: "reps", sets: 1, programExerciseId: "pe1" });
    f.rows[2] = x;
    expect(buildPortalLog(exerciseSession, f, false)).toMatchObject({ sets: 3 });
    expect(saveSummary(exerciseSession, f).sets).toBe(3);
  });

  test("nothing to log, or cardio with no activity, can't be saved", () => {
    const empty = form(exerciseSession, { rows: rowsOfSession(exerciseSession).map((r) => ({ ...r, weight: "", reps: "" })) });
    expect(buildPortalLog(exerciseSession, empty, false)).toEqual({ error: "kg", sets: 2, programExerciseId: "pe1" });
    const missed = form(exerciseSession, { rows: rowsOfSession(exerciseSession).map((r) => ({ ...r, skipped: true })) });
    expect(buildPortalLog(exerciseSession, missed, false)).toEqual({ error: "nothing" });
    expect(buildPortalLog(cardio, form(cardio, { cardio: { ...cardioFormOf(null) } }), false)).toEqual({ error: "activity" });
    const f = form(cardio, { readiness: { energy: 7, sleep: 4, soreness: null }, notes: " good " });
    f.cardio.rpe = 4;
    const ok = buildPortalLog(cardio, f, false);
    expect(ok).toMatchObject({ input: { kind: "cardio", cardio: { modality: "Run", durationSec: 1800, durationMin: 30, rpe: 4 }, perceivedEnergy: 7, readiness: { sleep: 4 }, notes: "good", sets: [] } });
    expect(buildPortalLog(cardio, form(cardio, { cardio: { ...cardioFormOf(cardio.cardio), durationSec: null } }), false)).toEqual({ error: "duration" });
    expect(buildPortalLog(cardio, form(cardio, { cardio: { ...cardioFormOf(cardio.cardio), skipped: "time" } }), false)).toMatchObject({
      input: { cardio: { modality: "Run", skipped: { reason: "time" } } },
    });
  });

  test("a draft round-trips; junk is dropped", () => {
    const f = form(exerciseSession, { notes: "knee ok", readiness: { energy: 6, sleep: null, soreness: 2 } });
    const back = parsePortalDraft(portalDraftJson(f), rowsOfSession(exerciseSession));
    expect(back).toMatchObject({ notes: "knee ok", readiness: { energy: 6, sleep: null, soreness: 2 }, date: "2026-11-16" });
    expect(back?.merged).toBe(false);
    expect(parsePortalDraft("{junk", rowsOfSession(exerciseSession))).toBeNull();
  });

  test("a coach edit keeps what still matches by row key, plus notes, readiness and flags", () => {
    const f = form(exerciseSession, { notes: "half way", readiness: { energy: 6, sleep: null, soreness: 2 }, flags: toggleFlag({}, "pe1", "pain") });
    f.rows[0] = { ...f.rows[0], weight: 105, reps: 7, planned: undefined };
    f.rows = [...f.rows, extraRow(f.rows[2], 2)];
    f.rows[3] = { ...f.rows[3], weight: "", reps: 60 };
    // the coach adds a third squat set and drops nothing
    const sq = exerciseSession.exercises[0];
    const edited: PortalSession = { ...exerciseSession, exercises: [{ ...sq, prescribedSets: [...sq.prescribedSets, { ...sq.prescribedSets[1], setNumber: 3 }] }, exerciseSession.exercises[1]] };
    const back = parsePortalDraft(portalDraftJson(f), rowsOfSession(edited))!;
    expect(back.merged).toBe(true);
    expect(back).toMatchObject({ notes: "half way", readiness: { energy: 6, soreness: 2 }, flags: { pe1: { kind: "pain" } } });
    expect(back.rows.map((r) => [r.key, r.weight, r.reps])).toEqual([
      ["pe1:1", 105, 7],
      ["pe1:2", 100, 6],
      ["pe1:3", 100, 6],
      ["pe2:1", "", 45],
      ["pe2:x2", "", 60],
    ]);
  });

  test("a coach edit that drops an exercise drops its sets, extras and flags, never the draft", () => {
    const f = form(exerciseSession, { notes: "knee ok", flags: toggleFlag({}, "pe2", "pain") });
    f.rows[0] = { ...f.rows[0], reps: 5 };
    const fewer = rowsOfSession({ ...exerciseSession, exercises: exerciseSession.exercises.slice(0, 1) });
    const back = parsePortalDraft(portalDraftJson(f), fewer)!;
    expect(back.merged).toBe(true);
    expect(back.notes).toBe("knee ok");
    expect(back.flags).toEqual({});
    expect(back.rows.map((r) => [r.key, r.reps])).toEqual([["pe1:1", 5], ["pe1:2", 6]]);
  });

  test("the member's own newer last load is not a coach edit", () => {
    const f = form(noTarget);
    f.rows[1] = { ...f.rows[1], weight: 50, reps: 12 };
    const later: PortalSession = structuredClone(noTarget);
    later.exercises[0].prescribedSets[0].lastWeightKg = 60;
    const back = parsePortalDraft(portalDraftJson(f), rowsOfSession(later))!;
    expect(back.merged).toBe(false);
    expect(back.rows.map((r) => [r.weight, r.reps])).toEqual([[55, 10], [50, 12], ["", 6]]);
  });

  test("a changed target: a set left as planned takes the new target, a typed one keeps the entry", () => {
    const f = form(exerciseSession);
    f.rows[1] = { ...f.rows[1], weight: 102.5, planned: undefined };
    const sq = exerciseSession.exercises[0];
    const heavier: PortalSession = { ...exerciseSession, exercises: [{ ...sq, prescribedSets: sq.prescribedSets.map((p) => ({ ...p, targetWeightKg: 110 })) }, exerciseSession.exercises[1]] };
    const back = parsePortalDraft(portalDraftJson(f), rowsOfSession(heavier))!;
    expect(back.merged).toBe(true);
    expect(back.rows.slice(0, 2).map((r) => r.weight)).toEqual([110, 102.5]);
    expect(back.rows[1].planned).toBeUndefined();
  });

  test("a coach swap in a slot: the new exercise, its own targets, nothing carried from the old one", () => {
    const f = form(exerciseSession, { flags: toggleFlag({}, "pe1", "pain") });
    f.rows[0] = { ...f.rows[0], weight: 105, reps: 7, rpe: 9, planned: undefined };
    f.rows = setSkipReason(skipExercise(f.rows, "pe1"), "pe1", "time");
    const sq = exerciseSession.exercises[0];
    // same program-exercise id, a new exercise: the coach swapped Back Squat for Leg Press
    const swapped: PortalSession = {
      ...exerciseSession,
      exercises: [{ ...sq, exerciseId: "ex-legpress", exerciseName: "Leg Press", prescribedSets: sq.prescribedSets.map((p) => ({ ...p, targetWeightKg: 60 })) }, exerciseSession.exercises[1]],
    };
    const back = parsePortalDraft(portalDraftJson(f), rowsOfSession(swapped))!;
    expect(back.merged).toBe(true);
    const lp = back.rows.filter((r) => r.programExerciseId === "pe1");
    expect(lp.map((r) => [r.exerciseId, r.slotExerciseId, r.name, r.weight, r.reps, r.rpe, r.exerciseSkip ?? null])).toEqual([
      ["ex-legpress", "ex-legpress", "Leg Press", 60, 6, "", null],
      ["ex-legpress", "ex-legpress", "Leg Press", 60, 6, "", null],
    ]);
    // the pain was on the squat, not the leg press
    expect(back.flags).toEqual({});
    const built = buildPortalLog(swapped, back, false);
    expect("input" in built && built.input.sets.filter((x) => x.programExerciseId === "pe1").every((x) => x.exerciseId === "ex-legpress")).toBe(true);
  });

  test("a whole-exercise skip covers sets the coach added to it", () => {
    const f = form(exerciseSession, { rows: setSkipReason(skipExercise(rowsOfSession(exerciseSession), "pe1"), "pe1", "time") });
    const sq = exerciseSession.exercises[0];
    const edited: PortalSession = { ...exerciseSession, exercises: [{ ...sq, prescribedSets: [...sq.prescribedSets, { ...sq.prescribedSets[1], setNumber: 3 }] }, exerciseSession.exercises[1]] };
    const back = parsePortalDraft(portalDraftJson(f), rowsOfSession(edited))!;
    expect(back.rows.filter((r) => r.programExerciseId === "pe1").every((r) => r.exerciseSkip?.reason === "time")).toBe(true);
  });

  test("an untouched prefill is the same form; any edit is not", () => {
    expect(sameForm(form(exerciseSession), form(exerciseSession))).toBe(true);
    expect(sameForm(form(exerciseSession), form(exerciseSession, { notes: "  " }))).toBe(true);
    const f = form(exerciseSession);
    f.rows[0].reps = 7;
    expect(sameForm(form(exerciseSession), f)).toBe(false);
    expect(sameForm(form(exerciseSession), form(exerciseSession, { readiness: { energy: 5, sleep: null, soreness: null } }))).toBe(false);
  });

  test("touched exercises: a changed cell or an extra set marks its exercise", () => {
    const pristine = rowsOfSession(exerciseSession);
    expect(touchedExercises(pristine, rowsOfSession(exerciseSession)).size).toBe(0);
    const rows = rowsOfSession(exerciseSession);
    rows[1].weight = 102.5;
    expect([...touchedExercises(pristine, rows)]).toEqual(["pe1"]);
    const more = [...rowsOfSession(exerciseSession), extraRow(rowsOfSession(exerciseSession)[2], 2)];
    expect([...touchedExercises(pristine, more)]).toEqual(["pe2"]);
  });
});

describe("edit log: the client's own entry reopens", () => {
  const entry = (sets: { pe: string; ex: string; n: number; kg: number | null; reps: number; rpe?: number; planned?: boolean }[]) => ({
    sets: sets.map((s) => ({ programExerciseId: s.pe, exerciseId: s.ex, setNumber: s.n, type: "working" as const, weightKg: s.kg, reps: s.reps, rpe: s.rpe ?? null, asPlanned: s.planned ?? false })),
    cardio: null,
    notes: "knee ok",
    perceivedEnergy: 6,
    readiness: { sleep: 2 },
    flags: null,
  });

  test("no entry (a coach's log, or none): the prescription", () => {
    expect(formOfSession(exerciseSession, "2026-11-16").rows).toEqual(rowsOfSession(exerciseSession));
    const coach = { ...exerciseSession, log: { id: "l1", loggedBy: "trainer" as const, date: "2026-11-15" } };
    expect(formOfSession(coach, "2026-11-16")).toMatchObject({ notes: "", date: "2026-11-16" });
  });

  test("saved values fill the rows; a set not saved reopens missed; extra sets come back", () => {
    const s: PortalSession = {
      ...exerciseSession,
      log: {
        id: "l1", loggedBy: "client", date: "2026-11-15",
        entry: entry([
          { pe: "pe1", ex: "ex-squat", n: 1, kg: 102.5, reps: 7, rpe: 8.5 },
          { pe: "pe1", ex: "ex-squat", n: 3, kg: 100, reps: 5 },
          { pe: "pe2", ex: "ex-plank", n: 1, kg: null, reps: 45, planned: true },
        ]),
      },
    };
    const f = formOfSession(s, "2026-11-16");
    expect(f.rows.map((r) => [r.key, r.weight, r.reps, r.rpe, r.skipped ?? false, r.extra ?? false])).toEqual([
      ["pe1:1", 102.5, 7, 8.5, false, false],
      ["pe1:2", 100, 6, "", true, false],
      ["pe1:x3", 100, 5, "", false, true],
      ["pe2:1", "", 45, "", false, false],
    ]);
    expect(f).toMatchObject({ notes: "knee ok", date: "2026-11-15", readiness: { energy: 6, sleep: 2, soreness: null } });
    // re-saving untouched keeps what was planned as planned, and what was confirmed as confirmed
    const r = buildPortalLog(s, f, true);
    if (!("input" in r)) throw new Error("expected input");
    expect(r.input.sets.map((x) => [x.setNumber, x.weightKg, x.reps, x.rpe, x.asPlanned ?? false])).toEqual([
      [1, 102.5, 7, 8.5, false],
      [3, 100, 5, undefined, false],
      [1, undefined, 45, undefined, true],
    ]);
  });

  test("the coach swapped the exercise since: the saved sets stay under the one they were done with", () => {
    const swapped: PortalSession = structuredClone(exerciseSession);
    swapped.exercises[0] = { ...swapped.exercises[0], exerciseId: "ex-legpress", exerciseName: "Leg Press", prescribedSets: [{ setNumber: 1, type: "working", reps: 12, amrap: false, targetWeightKg: 180 }] };
    swapped.exercises[1] = { ...swapped.exercises[1], exerciseId: "ex-row", exerciseName: "Row", prescribedSets: [{ setNumber: 1, type: "working", reps: 10, amrap: false, targetWeightKg: 40 }] };
    const e = entry([
      { pe: "pe1", ex: "ex-squat", n: 1, kg: 102.5, reps: 7, rpe: 8 },
      { pe: "pe1", ex: "ex-squat", n: 3, kg: 90, reps: 5 },
      { pe: "pe2", ex: "ex-plank", n: 1, kg: null, reps: 300, planned: true },
    ]);
    Object.assign(e.sets[1], { extra: true });
    Object.assign(e.sets[2], { timed: true });
    const s: PortalSession = { ...swapped, log: { id: "l1", loggedBy: "client", date: "2026-11-15", entry: { ...e, exerciseNames: { "ex-squat": "Back Squat", "ex-plank": "Plank" } } } };
    const f = formOfSession(s, "2026-11-16");
    expect(f.rows.map((r) => [r.key, r.name, r.exerciseId, r.weight, r.reps, r.rx, r.timed, r.exerciseId !== r.slotExerciseId])).toEqual([
      ["pe1:1", "Back Squat", "ex-squat", 102.5, 7, null, false, true],
      ["pe1:x3", "Back Squat", "ex-squat", 90, 5, null, false, true],
      ["pe2:1", "Plank", "ex-plank", "", 300, null, true, true],
    ]);
    const built = buildPortalLog(s, f, true);
    if (!("input" in built)) throw new Error("expected input");
    expect(built.input.sets.map((x) => [x.programExerciseId, x.exerciseId, x.setNumber, x.weightKg, x.reps, x.asPlanned ?? false])).toEqual([
      ["pe1", "ex-squat", 1, 102.5, 7, false],
      ["pe1", "ex-squat", 3, 90, 5, false],
      ["pe2", "ex-plank", 1, undefined, 300, true],
    ]);
    // a draft of that edit, begun before the swap, keeps its entries once and under the same exercise
    // (the added set follows the exercise's last one, as after any coach edit)
    const before: PortalSession = { ...exerciseSession, log: s.log };
    const draft = formOfSession(before, "2026-11-16");
    draft.rows[0].reps = 8;
    const back = parsePortalDraft(portalDraftJson(draft), f.rows)!;
    expect(back.rows.map((r) => [r.exerciseId, r.setNumber, r.weight, r.reps])).toEqual([["ex-squat", 1, 102.5, 8], ["ex-squat", 2, 90, 5], ["ex-plank", 1, "", 300]]);
  });

  test("the coach took the exercise out since: its sets are kept, last, under its own name", () => {
    const e = entry([
      { pe: "pe1", ex: "ex-squat", n: 1, kg: 102.5, reps: 7, rpe: 8 },
      { pe: "pe1", ex: "ex-squat", n: 3, kg: 90, reps: 5 },
      { pe: "pe2", ex: "ex-plank", n: 1, kg: null, reps: 45 },
    ]);
    Object.assign(e.sets[1], { extra: true });
    const plankOnly: PortalSession = { ...exerciseSession, exercises: [exerciseSession.exercises[1]], log: { id: "l1", loggedBy: "client", date: "2026-11-15", entry: { ...e, exerciseNames: { "ex-squat": "Back Squat" } } } };
    const f = formOfSession(plankOnly, "2026-11-16");
    expect(f.rows.map((r) => [r.key, r.name, r.weight, r.reps, r.rpe, r.rx, !!r.extra])).toEqual([
      ["pe2:1", "Plank", "", 45, "", expect.anything(), false],
      ["pe1:1", "Back Squat", 102.5, 7, 8, null, false],
      ["pe1:x3", "Back Squat", 90, 5, "", null, true],
    ]);
    f.rows[1].reps = 8;
    const built = buildPortalLog(plankOnly, f, true);
    if (!("input" in built)) throw new Error("expected input");
    expect(built.input.sets.map((x) => [x.programExerciseId, x.exerciseId, x.setNumber, x.weightKg, x.reps, x.rpe])).toEqual([
      ["pe2", "ex-plank", 1, undefined, 45, undefined],
      ["pe1", "ex-squat", 1, 102.5, 8, 8],
      ["pe1", "ex-squat", 3, 90, 5, undefined],
    ]);
    // a draft of that edit, begun before the exercise went, keeps what was typed
    // (the added set follows the exercise's last one, as after any coach edit)
    const draft = formOfSession({ ...exerciseSession, log: plankOnly.log }, "2026-11-16");
    draft.rows[0].reps = 9;
    const back = parsePortalDraft(portalDraftJson(draft), formOfSession(plankOnly, "2026-11-16").rows)!;
    expect(back.rows.map((r) => [r.name, r.setNumber, r.reps])).toEqual([["Plank", 1, 45], ["Back Squat", 1, 9], ["Back Squat", 2, 5]]);
  });

  test("a skip and a pain stay with the exercise they were given for, swapped or removed since", () => {
    const flags = [
      { programExerciseId: "pe1", exerciseId: "ex-squat", kind: "skipped" as const, reason: "pain" as const },
      { programExerciseId: "pe2", exerciseId: "ex-plank", kind: "pain" as const, note: "low back" },
      { programExerciseId: "pe9", exerciseId: "ex-lunge", kind: "skipped" as const },
    ];
    const swapped: PortalSession = structuredClone(exerciseSession);
    swapped.exercises[0] = { ...swapped.exercises[0], exerciseId: "ex-legpress", exerciseName: "Leg Press" };
    swapped.exercises[1] = { ...swapped.exercises[1], exerciseId: "ex-row", exerciseName: "Row", prescribedSets: [{ setNumber: 1, type: "working", reps: 10, amrap: false, targetWeightKg: 40 }] };
    swapped.exercises.push({ id: "pe3", exerciseId: "ex-curl", exerciseName: "Curl", order: 2, prescribedSets: [{ setNumber: 1, type: "working", reps: 10, amrap: false, targetWeightKg: 10 }] });
    const names = { "ex-squat": "Back Squat", "ex-plank": "Plank", "ex-lunge": "Lunge" };
    const e = { ...entry([{ pe: "pe3", ex: "ex-curl", n: 1, kg: 10, reps: 10 }]), flags, exerciseNames: names };
    const s: PortalSession = { ...swapped, log: { id: "l1", loggedBy: "client", date: "2026-11-15", entry: e } };
    const f = formOfSession(s, "2026-11-16");
    // nothing of the new exercises' plan shows on them
    expect(f.rows.map((r) => [r.key, r.name, r.weight, r.reps, r.rx === null, !!r.skipped, r.exerciseSkip?.reason])).toEqual([
      ["pe1:1", "Back Squat", "", "", true, true, "pain"],
      ["pe1:2", "Back Squat", "", "", true, true, "pain"],
      ["pe2:1", "Plank", "", "", true, true, undefined],
      ["pe3:1", "Curl", 10, 10, false, false, undefined],
      ["pe9:1", "Lunge", "", "", true, true, null],
    ]);
    const built = buildPortalLog(s, f, true);
    if (!("input" in built)) throw new Error("expected input");
    expect(built.input.flags).toEqual(flags);
    expect(built.input.sets).toHaveLength(1);
    // done after all: its sets are the old exercise's too
    const undone = unskipExercise(f.rows, "pe1").map((r) => (r.key === "pe1:1" ? { ...r, weight: 90, reps: 5 } : r.key === "pe1:2" ? { ...r, skipped: true } : r));
    const again = buildPortalLog(s, { ...f, rows: undone }, true);
    if (!("input" in again)) throw new Error("expected input");
    expect(again.input.sets[0]).toMatchObject({ programExerciseId: "pe1", exerciseId: "ex-squat", weightKg: 90, reps: 5 });
  });

  test("undoing a skip on a slot the coach has swapped since opens the new exercise's plan", () => {
    const swapped: PortalSession = structuredClone(exerciseSession);
    swapped.exercises[0] = { ...swapped.exercises[0], exerciseId: "ex-legpress", exerciseName: "Leg Press" };
    const flags = [{ programExerciseId: "pe1", exerciseId: "ex-squat", kind: "skipped" as const, reason: "pain" as const }];
    const e = { ...entry([{ pe: "pe2", ex: "ex-plank", n: 1, kg: null, reps: 45 }]), flags, exerciseNames: { "ex-squat": "Back Squat" } };
    const s: PortalSession = { ...swapped, log: { id: "l1", loggedBy: "client", date: "2026-11-15", entry: e } };
    const f = formOfSession(s, "2026-11-16");
    const undone = unskipExercise(f.rows, "pe1");
    const rows = logForm.openSwappedSlot(s, undone, "pe1", {});
    expect(rows.filter((r) => r.programExerciseId === "pe1")).toEqual(rowsOfSession(s).filter((r) => r.programExerciseId === "pe1"));
    expect(rows.filter((r) => r.programExerciseId === "pe2")).toEqual(f.rows.filter((r) => r.programExerciseId === "pe2"));
    const built = buildPortalLog(s, { ...f, rows }, true);
    if (!("input" in built)) throw new Error("expected input");
    expect(built.input.sets[0]).toMatchObject({ programExerciseId: "pe1", exerciseId: "ex-legpress" });
    expect(built.input.flags ?? []).toEqual([]);
    // sets typed under the old exercise, or a pain kept there, stay with it
    const typed = undone.map((r) => (r.key === "pe1:1" ? { ...r, weight: 90, reps: 5 } : r));
    expect(logForm.openSwappedSlot(s, typed, "pe1", {})).toEqual(typed);
    expect(logForm.openSwappedSlot(s, undone, "pe1", { pe1: { kind: "pain", note: "" } })).toEqual(undone);
  });

  test("a draft over a saved log with an added set opens as it was: no coach edit, no second copy", () => {
    const logged: PortalSession = { ...exerciseSession, log: { id: "l1", loggedBy: "client", date: "2026-11-16", entry: entry([{ pe: "pe1", ex: "ex-squat", n: 1, kg: 100, reps: 6 }, { pe: "pe1", ex: "ex-squat", n: 2, kg: 100, reps: 6 }, { pe: "pe1", ex: "ex-squat", n: 3, kg: 90, reps: 5 }, { pe: "pe2", ex: "ex-plank", n: 1, kg: null, reps: 45 }]) } };
    const f = formOfSession(logged, "2026-11-16");
    const extras = f.rows.filter((r) => r.extra).length;
    expect(extras).toBeGreaterThan(0);
    f.rows[0] = { ...f.rows[0], reps: 7 };
    const back = parsePortalDraft(portalDraftJson(f), formOfSession(logged, "2026-11-16").rows)!;
    expect(back.merged).toBe(false);
    expect(back.rows).toEqual(JSON.parse(JSON.stringify(f.rows)));
  });

  test("an older build's cardio draft reads as the current form", () => {
    const f = form(cardio);
    const raw = JSON.stringify({ ...JSON.parse(portalDraftJson(f)), cardio: { modality: "Run", durationMin: "25", hrZone: "2", intensity: "", distanceKm: "4", rpe: "" } });
    expect(parsePortalDraft(raw, f.rows)?.cardio).toMatchObject({ modality: "Run", durationSec: 1500, distanceKm: 4, rpe: null });
  });

  test("a saved cardio entry reopens its numbers", () => {
    const s: PortalSession = {
      ...cardio,
      log: { id: "l2", loggedBy: "client", date: "2026-11-15", entry: { ...entry([]), cardio: { modality: "Bike", durationMin: 40, rpe: 6 } } },
    };
    expect(formOfSession(s, "2026-11-16").cardio).toMatchObject({ modality: "Bike", durationSec: 2400, rpe: 6, distanceKm: null, skipped: null });
  });
});

describe("skip, something hurt, missed set", () => {
  test("pain on an exercise and a skipped exercise go out as flags, in the trainer's vocabulary", () => {
    const f = form(exerciseSession);
    f.flags = toggleFlag({}, "pe1", "pain");
    f.flags = setFlagNote(f.flags, "pe1", " left knee ");
    f.rows = setSkipReason(skipExercise(f.rows, "pe2"), "pe2", "time");
    const r = buildPortalLog(exerciseSession, f, false);
    if (!("input" in r)) throw new Error("expected input");
    expect(r.input.flags).toEqual([
      { programExerciseId: "pe1", exerciseId: "ex-squat", kind: "pain", note: "left knee" },
      { programExerciseId: "pe2", exerciseId: "ex-plank", kind: "skipped", reason: "time" },
    ]);
    // the skipped plank sends no sets
    expect(r.input.sets.map((s) => s.programExerciseId)).toEqual(["pe1", "pe1"]);
  });

  test("no flags: none sent", () => {
    const r = buildPortalLog(exerciseSession, form(exerciseSession), false);
    expect(r).not.toHaveProperty("input.flags");
  });

  test("a missed set is not sent, unlike 0 reps", () => {
    const f = form(exerciseSession);
    f.rows[1] = { ...f.rows[1], skipped: true };
    f.rows[2] = { ...f.rows[2], reps: 0 };
    const r = buildPortalLog(exerciseSession, f, false);
    if (!("input" in r)) throw new Error("expected input");
    expect(r.input.sets.map((s) => [s.programExerciseId, s.setNumber, s.reps])).toEqual([
      ["pe1", 1, 6],
      ["pe2", 1, 0],
    ]);
  });

  test("marking a set missed or flagging pain is an edit; both survive a draft", () => {
    const f = form(exerciseSession);
    f.rows[0] = { ...f.rows[0], skipped: true };
    expect(sameForm(form(exerciseSession), f)).toBe(false);
    const g = form(exerciseSession, { flags: toggleFlag({}, "pe1", "pain") });
    expect(sameForm(form(exerciseSession), g)).toBe(false);
    const back = parsePortalDraft(portalDraftJson({ ...g, rows: f.rows }), rowsOfSession(exerciseSession));
    expect(back?.flags).toEqual({ pe1: { kind: "pain", note: "" } });
    expect(back?.rows[0].skipped).toBe(true);
  });

  test("a saved entry reopens its pain flag and its skipped exercise", () => {
    const s: PortalSession = {
      ...exerciseSession,
      log: {
        id: "l1", loggedBy: "client", date: "2026-11-15",
        entry: {
          sets: [{ programExerciseId: "pe1", exerciseId: "ex-squat", setNumber: 1, type: "working", weightKg: 100, reps: 6, rpe: null, asPlanned: false }],
          cardio: null, notes: null, perceivedEnergy: null, readiness: null,
          flags: [
            { programExerciseId: "pe1", exerciseId: "ex-squat", kind: "pain", note: "knee" },
            { programExerciseId: "pe2", exerciseId: "ex-plank", kind: "skipped", reason: "equipment" },
          ],
        },
      },
    };
    const f = formOfSession(s, "2026-11-16");
    expect(f.flags).toEqual({ pe1: { kind: "pain", note: "knee" } });
    expect(f.rows.find((r) => r.programExerciseId === "pe2")?.exerciseSkip).toEqual({ reason: "equipment" });
  });
});

describe("every exercise skipped: the session is noted as not done", () => {
  const skipAll = (s: PortalSession, over: Partial<PortalLogForm> = {}) =>
    form(s, { rows: s.exercises.reduce((rows, e) => skipExercise(rows, e.id), rowsOfSession(s)), ...over });

  test("it saves with no sets, each skip and its reason, and the button knows", () => {
    const f = skipAll(exerciseSession);
    f.rows = setSkipReason(f.rows, "pe1", "pain");
    expect(saveSummary(exerciseSession, f)).toMatchObject({ sets: 0, skipped: true });
    expect(buildPortalLog(exerciseSession, f, false)).toEqual({
      input: {
        programSessionId: "ps1", date: "2026-11-16", kind: "exercises", sets: [], notes: undefined,
        flags: [
          { programExerciseId: "pe1", exerciseId: "ex-squat", kind: "skipped", reason: "pain" },
          { programExerciseId: "pe2", exerciseId: "ex-plank", kind: "skipped" },
        ],
      },
      sets: 0,
      skipped: true,
    });
  });

  test("sets missed one by one, or one exercise not skipped, still ask for a set", () => {
    const missed = form(exerciseSession);
    missed.rows = missed.rows.map((r) => ({ ...r, skipped: true }));
    expect(saveSummary(exerciseSession, missed).skipped).toBe(false);
    expect(buildPortalLog(exerciseSession, missed, false)).toEqual({ error: "nothing" });
    const half = form(exerciseSession);
    half.rows = skipExercise(half.rows, "pe1").map((r) => ({ ...r, skipped: true }));
    expect(buildPortalLog(exerciseSession, half, false)).toEqual({ error: "nothing" });
  });

  test("a skipped exercise beside a logged one is a normal log", () => {
    const f = form(exerciseSession);
    f.rows = skipExercise(f.rows, "pe1");
    expect(buildPortalLog(exerciseSession, f, false)).toMatchObject({ sets: 1, skipped: false });
  });

  test("a skipped cardio says so too", () => {
    const f = form(cardio);
    f.cardio = { ...f.cardio, skipped: { reason: "time" } } as typeof f.cardio;
    expect(buildPortalLog(cardio, f, false)).toMatchObject({ sets: 0, skipped: true });
  });

  test("reopened, one skip undone and its sets logged, it saves as a session done", () => {
    const saved: PortalSession = {
      ...exerciseSession,
      log: {
        id: "l1", loggedBy: "client", date: "2026-11-15", skipped: true,
        entry: {
          sets: [], cardio: null, notes: null, perceivedEnergy: null, readiness: null,
          flags: [
            { programExerciseId: "pe1", exerciseId: "ex-squat", kind: "skipped", reason: "time" },
            { programExerciseId: "pe2", exerciseId: "ex-plank", kind: "skipped" },
          ],
        },
      },
    };
    const f = formOfSession(saved, "2026-11-16");
    expect(buildPortalLog(saved, f, true)).toMatchObject({ sets: 0, skipped: true });
    const undone = { ...f, rows: unskipExercise(f.rows, "pe1") };
    expect(buildPortalLog(saved, undone, true)).toMatchObject({
      skipped: false,
      input: {
        onDuplicate: "replace",
        sets: [{ programExerciseId: "pe1", setNumber: 1, weightKg: 100 }, { programExerciseId: "pe1", setNumber: 2, weightKg: 100 }],
        flags: [{ programExerciseId: "pe2", kind: "skipped" }],
      },
    });
  });
});

describe("offline: the opened week is kept on this phone", () => {
  const week = { week: 2, startDate: "2026-11-16", endDate: "2026-11-22", loggable: true, sessions: [exerciseSession] };
  test("a cached week opens its session again while the week lasts", () => {
    const raw = portalWeekCacheJson(week, "c1");
    expect(cachedSession(raw, "ps1", "2026-11-18", "c1")?.session.id).toBe("ps1");
    expect(cachedSession(raw, "ps1", "2026-11-18", "c1")?.week.endDate).toBe("2026-11-22");
  });
  test("another session, a week that has ended, or junk: nothing", () => {
    const raw = portalWeekCacheJson(week, "c1");
    expect(cachedSession(raw, "nope", "2026-11-18", "c1")).toBeNull();
    expect(cachedSession(raw, "ps1", "2026-11-23", "c1")).toBeNull();
    expect(cachedSession("{junk", "ps1", "2026-11-18", "c1")).toBeNull();
    expect(cachedSession(null, "ps1", "2026-11-18", "c1")).toBeNull();
  });
  test("another member's copy, or one an older build kept without a member, is never opened", () => {
    expect(cachedSession(portalWeekCacheJson(week, "c1"), "ps1", "2026-11-18", "c2")).toBeNull();
    expect(cachedSession(JSON.stringify(week), "ps1", "2026-11-18", "c1")).toBeNull();
  });
  test("the whole week page opens from this phone while its week lasts, for the member who kept it", () => {
    const dto = { program: { id: "p1", name: "Base" }, currentWeek: 2, weeks: [week, { ...week, week: 3, loggable: false }], cardio: null };
    expect(cachedWeekDto(portalWeekDtoCacheJson(dto, "c1"), "2026-11-20", "c1")?.weeks).toHaveLength(2);
    expect(cachedWeekDto(portalWeekDtoCacheJson(dto, "c1"), "2026-11-23", "c1")).toBeNull();
    expect(cachedWeekDto(portalWeekDtoCacheJson({ ...dto, weeks: [] }, "c1"), "2026-11-20", "c1")).toBeNull();
    expect(cachedWeekDto("{junk", "2026-11-20", "c1")).toBeNull();
    expect(cachedWeekDto(portalWeekDtoCacheJson(dto, "c1"), "2026-11-20", "c2")).toBeNull();
    expect(cachedWeekDto(JSON.stringify(dto), "2026-11-20", "c1")).toBeNull();
  });
});

describe("offline: last week's open sessions", () => {
  const cur = { week: 3, startDate: "2026-11-23", endDate: "2026-11-29", loggable: true, sessions: [exerciseSession] };
  const last = { week: 2, startDate: "2026-11-16", endDate: "2026-11-22", loggable: true, sessions: [{ ...exerciseSession, id: "old1" }] };
  const dto = { program: { id: "p1", name: "Base" }, currentWeek: 3, weeks: [cur], lastWeek: last, cardio: null };
  test("opens from the kept week page while this week lasts, for the member who kept it", () => {
    const raw = portalWeekDtoCacheJson(dto, "c1");
    expect(cachedLastWeekSession(raw, "old1", "2026-11-24", "c1")?.week.startDate).toBe("2026-11-16");
    expect(cachedLastWeekSession(raw, "old1", "2026-11-24", "c2")).toBeNull();
    expect(cachedLastWeekSession(raw, "old1", "2026-11-30", "c1")).toBeNull();
    expect(cachedLastWeekSession(raw, "ps1", "2026-11-24", "c1")).toBeNull();
    expect(cachedLastWeekSession(portalWeekDtoCacheJson({ ...dto, lastWeek: null }, "c1"), "old1", "2026-11-24", "c1")).toBeNull();
    expect(cachedLastWeekSession(null, "old1", "2026-11-24", "c1")).toBeNull();
  });
});

describe("drafts are kept per member", () => {
  const memory = (init: Record<string, string> = {}) => {
    const m = new Map(Object.entries(init));
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
      keys: () => [...m.keys()],
    };
  };

  test("each member's draft has its own key", () => {
    expect(portalDraftKey("c1", "ps1")).not.toBe(portalDraftKey("c2", "ps1"));
    const store = memory({ [portalDraftKey("c1", "ps1")]: "mine" });
    expect(readPortalDraft(store, "c1", "ps1")).toBe("mine");
    expect(readPortalDraft(store, "c2", "ps1")).toBeNull();
  });

  test("an older build's draft moves to the member's key, never lost", () => {
    const store = memory({ "pt:portal-log-draft:ps1": "old" });
    expect(readPortalDraft(store, "c1", "ps1")).toBe("old");
    expect(store.keys()).toEqual([portalDraftKey("c1", "ps1")]);
    expect(readPortalDraft(store, "c1", "ps1")).toBe("old");
  });

  test("the member's own key wins over an older build's leftover", () => {
    const store = memory({ "pt:portal-log-draft:ps1": "old", [portalDraftKey("c1", "ps1")]: "new" });
    expect(readPortalDraft(store, "c1", "ps1")).toBe("new");
  });
});

describe("draftWrite: compare-and-set on the stored draft", () => {
  const f = form(exerciseSession, { notes: "a" });
  const json = (over: Partial<PortalLogForm> = {}, at = "2026-11-24T10:00:00.000Z") => JSON.stringify({ ...f, ...over, savedAt: at });

  test("an unchanged form isn't written again, whatever its savedAt", () => {
    expect(draftWrite(json({}, "2026-11-24T10:05:00.000Z"), json(), json())).toBe("skip");
    expect(draftWrite(null, null, null)).toBe("skip");
  });

  test("a change over what this tab last wrote (or found) is written", () => {
    expect(draftWrite(json({ notes: "b" }), json(), json())).toBe("write");
    expect(draftWrite(json(), null, null)).toBe("write");
    expect(draftWrite(null, json(), json())).toBe("write");
  });

  test("someone else changed or cleared the stored draft since: never overwritten", () => {
    expect(draftWrite(json({ notes: "b" }), json({ notes: "other tab" }), json())).toBe("conflict");
    expect(draftWrite(json({ notes: "b" }), null, json())).toBe("conflict");
    expect(draftWrite(json({ notes: "b" }), json(), null)).toBe("conflict");
  });
});

describe("session duration: first entry to Save", () => {
  const at = (iso: string) => Date.parse(iso);
  const timed = (startedAt: string | null, date = "2026-11-16") => form(exerciseSession, { startedAt, date });
  test("a session logged live sends its minutes", () => {
    const r = buildPortalLog(exerciseSession, timed("2026-11-16T10:00:00Z"), false, at("2026-11-16T10:52:20Z"));
    expect(r).toMatchObject({ input: { durationMin: 52 } });
  });
  test("correcting a saved log sends no time: ten minutes of editing isn't how long the session took", () => {
    expect(buildPortalLog(exerciseSession, timed("2026-11-16T12:00:00Z"), true, at("2026-11-16T12:10:00Z"))).not.toHaveProperty("input.durationMin");
  });
  test("a quick entry after the fact, a back-dated log, or no first entry: no duration", () => {
    expect(buildPortalLog(exerciseSession, timed("2026-11-16T10:00:00Z"), false, at("2026-11-16T10:03:00Z"))).not.toHaveProperty("input.durationMin");
    expect(buildPortalLog(exerciseSession, timed("2026-11-16T10:00:00Z", "2026-11-15"), false, at("2026-11-16T10:52:00Z"))).not.toHaveProperty("input.durationMin");
    expect(buildPortalLog(exerciseSession, timed(null), false, at("2026-11-16T10:52:00Z"))).not.toHaveProperty("input.durationMin");
    expect(buildPortalLog(exerciseSession, timed("2026-11-16T04:00:00Z"), false, at("2026-11-16T10:52:00Z"))).not.toHaveProperty("input.durationMin");
  });
});

describe("a form left open overnight", () => {
  const week = { startDate: "2026-11-16", endDate: "2026-11-22" };
  const anyDay: PortalSession = { ...exerciseSession, weekday: null };

  test("untouched, it moves to the new day; with an entry it keeps its date", () => {
    const f = logForm.openedForm(anyDay, week, "2026-11-17");
    expect(f.date).toBe("2026-11-17");
    expect(logForm.dateOnNewDay(anyDay, week, f, "2026-11-17", "2026-11-18")).toBe("2026-11-18");
    f.rows[0].reps = 7;
    expect(logForm.dateOnNewDay(anyDay, week, f, "2026-11-17", "2026-11-18")).toBe("2026-11-17");
  });

  test("a date the member picked stays, and the new day never opens past the week's end", () => {
    const f = logForm.openedForm(anyDay, week, "2026-11-22");
    expect(logForm.dateOnNewDay(anyDay, week, f, "2026-11-22", "2026-11-23")).toBe("2026-11-22");
    expect(logForm.dateOnNewDay(anyDay, week, { ...f, date: "2026-11-20" }, "2026-11-22", "2026-11-23")).toBe("2026-11-20");
  });
});

test("clearing the date keeps the last one; a picked day replaces it", () => {
  expect(logForm.pickedDate("", "2026-11-16")).toBe("2026-11-16");
  expect(logForm.pickedDate("2026-11-15", "2026-11-16")).toBe("2026-11-15");
});

describe("defaultLogDate", () => {
  // week of Mon 2026-11-16
  test("a planned day that has passed opens on that day", () => {
    expect(defaultLogDate({ weekday: 2 }, "2026-11-16", "2026-11-19")).toBe("2026-11-17");
  });
  test("today or a later planned day, any-day sessions and no week open on today", () => {
    expect(defaultLogDate({ weekday: 4 }, "2026-11-16", "2026-11-19")).toBe("2026-11-19");
    expect(defaultLogDate({ weekday: 6 }, "2026-11-16", "2026-11-19")).toBe("2026-11-19");
    expect(defaultLogDate({ weekday: null }, "2026-11-16", "2026-11-19")).toBe("2026-11-19");
    expect(defaultLogDate({ weekday: 2 }, null, "2026-11-19")).toBe("2026-11-19");
    // last week's catch-up opens on the planned day, or the week's last day when there is none
    expect(defaultLogDate({ weekday: 7 }, "2026-11-16", "2026-11-23", "2026-11-22")).toBe("2026-11-22");
    expect(defaultLogDate({ weekday: 2 }, "2026-11-16", "2026-11-23", "2026-11-22")).toBe("2026-11-17");
    expect(defaultLogDate({ weekday: null }, "2026-11-16", "2026-11-23", "2026-11-22")).toBe("2026-11-22");
    // a week still on is unchanged
    expect(defaultLogDate({ weekday: null }, "2026-11-16", "2026-11-19", "2026-11-22")).toBe("2026-11-19");
  });
});

describe("bodyweight or load: each set's load cell", () => {
  const S = (n: number, over: Partial<PortalSession["exercises"][number]["prescribedSets"][number]> = {}) => ({ setNumber: n, type: "working" as const, reps: 10, amrap: false, targetWeightKg: null, ...over });
  const s: PortalSession = {
    ...exerciseSession,
    id: "ps-bw",
    exercises: [
      // a dumbbell move done unloaded last time
      { id: "pa", exerciseId: "ex-stepup", exerciseName: "Step-up", order: 0, group: "A", last: { date: "2026-11-09", weightKg: null, reps: 10, rpe: null }, prescribedSets: [S(1, { lastWeightKg: 12 }), S(2), S(3)] },
      // no target, no history: kg, blank
      { id: "pb", exerciseId: "ex-wall", exerciseName: "Wall Ball", order: 1, group: "A", prescribedSets: [S(1), S(2), S(3)] },
      // the library says bodyweight
      { id: "pc", exerciseId: "ex-pullup", exerciseName: "Pull-up", order: 2, bodyweight: true, prescribedSets: [S(1, { reps: 6 }), S(2, { reps: 6 })] },
      // bodyweight move, but the coach set a load: kg
      { id: "pd", exerciseId: "ex-dip", exerciseName: "Dip", order: 3, bodyweight: true, prescribedSets: [S(1, { reps: 8, targetWeightKg: 10 })] },
      // last time with load: kg, prefilled
      { id: "pe", exerciseId: "ex-lunge", exerciseName: "Lunge", order: 4, last: { date: "2026-11-09", weightKg: 16, reps: 10, rpe: null }, prescribedSets: [S(1, { lastWeightKg: 16 })] },
    ],
  };
  const loads = (rows: PortalRow[]) => rows.map((r) => `${r.key}=${r.load}`);

  test("starting mode: coach target → kg; library bodyweight → BW; last time unloaded → BW; else kg", () => {
    const rows = rowsOfSession(s);
    expect(loads(rows)).toEqual(["pa:1=bw", "pa:2=bw", "pa:3=bw", "pb:1=kg", "pb:2=kg", "pb:3=kg", "pc:1=bw", "pc:2=bw", "pd:1=kg", "pe:1=kg"]);
    // a set that starts BW carries no hidden kg, even with a last load on file
    expect(rows[0].weight).toBe("");
    expect(rows.find((r) => r.key === "pe:1")?.weight).toBe(16);
  });

  test("a cable move opens in kg even when last time had no load", () => {
    const rope: PortalSession = {
      ...s,
      exercises: [{ id: "pr", exerciseId: "ex-ropecrunch", exerciseName: "Rope crunch", order: 0, equipment: "cable", last: { date: "2026-11-09", weightKg: null, reps: 12, rpe: 7 }, prescribedSets: [S(1, { reps: 12 })] }],
    };
    expect(loads(rowsOfSession(rope))).toEqual(["pr:1=kg"]);
  });

  test("BW sets save with no kg and no 'needs a weight'; a blank kg-mode cell still does", () => {
    const f = form(s);
    expect(buildPortalLog(s, f, false)).toEqual({ error: "kg", sets: 3, programExerciseId: "pb" });
    expect(setsMissingKg(s, f.rows).map((r) => r.key)).toEqual(["pb:1", "pb:2", "pb:3"]);
    for (const r of f.rows) if (r.programExerciseId === "pb") r.weight = 9;
    const ok = buildPortalLog(s, f, false);
    if (!("input" in ok)) throw new Error("expected input");
    expect(ok.input.sets.filter((x) => x.programExerciseId === "pa").map((x) => [x.weightKg, x.asPlanned])).toEqual([[undefined, true], [undefined, true], [undefined, true]]);
    // a library-bodyweight move switched to kg and left blank does need its weight
    const added = { ...f, rows: setLoad(f.rows, "pc:1", "kg") };
    expect(setsMissingKg(s, added.rows).map((r) => r.key)).toEqual(["pc:1", "pc:2"]);
  });

  test("a kg typed then switched back to BW is not sent; switching back to kg brings it back", () => {
    const f = form(s);
    let rows = setLoad(f.rows, "pa:1", "kg");
    rows = rows.map((r) => (r.key === "pa:1" ? { ...r, weight: 12 } : r));
    rows = setLoad(rows, "pa:1", "bw");
    const b = buildPortalLog(s, { ...f, rows: rows.map((r) => (r.programExerciseId === "pb" ? { ...r, weight: 9 } : r)) }, false);
    if (!("input" in b)) throw new Error("expected input");
    expect(b.input.sets[0]).toMatchObject({ programExerciseId: "pa", weightKg: undefined });
    expect(setLoad(rows, "pa:1", "kg").find((r) => r.key === "pa:1")?.weight).toBe(12);
  });

  test("a switch carries to the exercise's later sets the member hasn't touched", () => {
    const rows = rowsOfSession(s);
    const typed = rows.map((r) => (r.key === "pb:3" ? { ...r, weight: 6 } : r));
    expect(loads(setLoad(typed, "pb:1", "bw")).slice(3, 6)).toEqual(["pb:1=bw", "pb:2=bw", "pb:3=kg"]);
    // from Set 2: Set 1 stays as it was
    expect(loads(setLoad(rows, "pa:2", "kg")).slice(0, 3)).toEqual(["pa:1=bw", "pa:2=kg", "pa:3=kg"]);
    // a set switched by hand is the member's choice: a later switch upstream leaves it
    const picked = setLoad(setLoad(rows, "pa:3", "kg"), "pa:1", "kg");
    expect(loads(setLoad(picked, "pa:1", "bw")).slice(0, 3)).toEqual(["pa:1=bw", "pa:2=bw", "pa:3=kg"]);
    // other exercises never follow
    expect(loads(setLoad(rows, "pa:1", "kg")).slice(3)).toEqual(loads(rows).slice(3));
  });

  test("a mode switch is an edit: the form isn't pristine and the exercise is touched", () => {
    const f = form(s);
    const g = { ...f, rows: setLoad(f.rows, "pc:2", "kg") };
    expect(sameForm(f, g)).toBe(false);
    expect([...touchedExercises(f.rows, g.rows)]).toEqual(["pc"]);
  });

  test("extra sets follow the set they copy", () => {
    const rows = rowsOfSession(s);
    expect(extraRow(rows[0], 4).load).toBe("bw");
    expect(extraRow(setLoad(rows, "pa:3", "kg")[2], 4).load).toBe("kg");
  });

  test("a draft keeps the chosen mode; an older draft without one reads its mode", () => {
    const f = form(s);
    const g = { ...f, rows: setLoad(f.rows, "pc:1", "kg").map((r) => (r.key === "pc:1" ? { ...r, weight: 10 } : r)) };
    expect(loads(parsePortalDraft(portalDraftJson(g), rowsOfSession(s))!.rows)).toEqual(loads(g.rows));
    // older build: no `load` on rows → a typed kg is kg, a blank cell opens as the session would
    const old = JSON.parse(portalDraftJson(g));
    old.rows = old.rows.map(({ load: _l, loadPicked: _p, ...r }: Record<string, unknown>) => r);
    const back = parsePortalDraft(JSON.stringify(old), rowsOfSession(s))!;
    expect(loads(back.rows)).toEqual(["pa:1=bw", "pa:2=bw", "pa:3=bw", "pb:1=kg", "pb:2=kg", "pb:3=kg", "pc:1=kg", "pc:2=bw", "pd:1=kg", "pe:1=kg"]);
  });

  test("a saved log reopens a no-kg set with reps as BW, a timed one untouched", () => {
    const saved: PortalSession = {
      ...s,
      log: {
        id: "l9", loggedBy: "client", date: "2026-11-15",
        entry: {
          sets: [
            { programExerciseId: "pa", exerciseId: "ex-stepup", setNumber: 1, type: "working", weightKg: null, reps: 10, rpe: null, asPlanned: true },
            { programExerciseId: "pa", exerciseId: "ex-stepup", setNumber: 2, type: "working", weightKg: 8, reps: 10, rpe: null, asPlanned: false },
            { programExerciseId: "pc", exerciseId: "ex-pullup", setNumber: 1, type: "working", weightKg: 10, reps: 6, rpe: null, asPlanned: false },
          ],
          cardio: null, notes: null, perceivedEnergy: null, readiness: null, flags: null,
        },
      },
    };
    const rows = formOfSession(saved, "2026-11-16").rows;
    expect(loads(rows.filter((r) => !r.skipped))).toEqual(["pa:1=bw", "pa:2=kg", "pc:1=kg"]);
    expect(formOfSession({ ...exerciseSession, log: { id: "l1", loggedBy: "client", date: "2026-11-15", entry: { sets: [{ programExerciseId: "pe2", exerciseId: "ex-plank", setNumber: 1, type: "working", weightKg: null, reps: 45, rpe: null, asPlanned: true }], cardio: null, notes: null, perceivedEnergy: null, readiness: null, flags: null } } }, "2026-11-16").rows.at(-1)?.load).toBe("kg");
  });
});

describe("movement prep on the portal log", () => {
  const withPrep: PortalSession = {
    ...exerciseSession,
    id: "ps9",
    exercises: [
      { id: "pp1", exerciseId: "ex-bike", exerciseName: "Easy bike", order: 0, block: "prep", prescribedSets: [{ setNumber: 1, type: "working", reps: 0, amrap: false, durationSeconds: 180, targetWeightKg: null }] },
      { id: "pp2", exerciseId: "ex-bridge", exerciseName: "Glute bridge", order: 1, block: "prep", prescribedSets: [{ setNumber: 1, type: "working", reps: 10, amrap: false, targetWeightKg: null }] },
      ...exerciseSession.exercises.map((e, i) => ({ ...e, order: i + 2 })),
    ],
  };

  test("the one-tap save never writes prep: rows are main work only", () => {
    const built = buildPortalLog(withPrep, form(withPrep), false);
    if (!("input" in built)) throw new Error("expected a payload");
    expect(built.input.sets.map((s) => s.programExerciseId)).toEqual(["pe1", "pe1", "pe2"]);
    expect(built.input.prepDone).toBeUndefined();
  });

  test("ticks go out with the log, stale ids dropped; the save line counts both", () => {
    const f = form(withPrep, { prepDone: ["pp2", "gone", "pe1"] });
    const built = buildPortalLog(withPrep, f, false);
    if (!("input" in built)) throw new Error("expected a payload");
    expect(built.input.prepDone).toEqual(["pp2"]);
    expect(saveSummary(withPrep, f)).toEqual({ sets: 3, skipped: false, prep: { done: 1, total: 2 } });
    expect(saveSummary(exerciseSession, form(exerciseSession)).prep).toBeNull();
  });

  test("prep alone is not a session", () => {
    const f = form(withPrep, { prepDone: ["pp1", "pp2"], rows: rowsOfSession(withPrep).map((r) => ({ ...r, skipped: true })) });
    expect(buildPortalLog(withPrep, f, false)).toEqual({ error: "nothing" });
    expect(saveSummary(withPrep, f).sets).toBe(0);
  });

  test("reopening a saved log brings back its ticks, and a draft keeps them", () => {
    const entry = { sets: [], cardio: null, notes: null, perceivedEnergy: null, readiness: null, flags: null, prepDone: ["pp1"] };
    const opened = formOfSession({ ...withPrep, log: { id: "l", loggedBy: "client", date: "2026-11-16", entry } }, "2026-11-16");
    expect(opened.prepDone).toEqual(["pp1"]);
    const draft = parsePortalDraft(portalDraftJson(form(withPrep, { prepDone: ["pp2"] })), rowsOfSession(withPrep));
    expect(draft?.prepDone).toEqual(["pp2"]);
    expect(sameForm(form(withPrep, { prepDone: [] }), form(withPrep, { prepDone: ["pp2"] }))).toBe(false);
  });
});

describe("added sets keep their own key", () => {
  const add = (rows: PortalRow[], pe: string) => withExtraSet(rows, pe, (n) => extraRow([...rows].reverse().find((r) => r.programExerciseId === pe)!, n));
  const keys = (rows: PortalRow[]) => rows.map((r) => r.key);

  test("add, add, remove, add: no two sets share a key", () => {
    let rows = add(add(rowsOfSession(exerciseSession), "pe1"), "pe1");
    rows = withoutExtra(rows, rows.find((r) => r.extra)!.key);
    rows = add(rows, "pe1");
    expect(rows.filter((r) => r.extra).map((r) => r.setNumber)).toEqual([3, 4]);
    expect(new Set(keys(rows)).size).toBe(rows.length);
  });

  test("a set added after one marked missed isn't missed itself", () => {
    const rows = rowsOfSession(exerciseSession).map((r) => (r.key === "pe1:2" ? { ...r, skipped: true } : r));
    const added = add(rows, "pe1").find((r) => r.extra)!;
    expect(added.skipped).toBeFalsy();
  });

  test("a stored draft with a repeated key opens with every set the member entered", () => {
    const f = form(exerciseSession);
    const x = extraRow(f.rows[1], 4);
    // what an older build left on the phone: Set 3 and Set 4 under one key
    f.rows = [...f.rows.slice(0, 2), { ...x, key: "pe1:x4", setNumber: 3, weight: 90, reps: 8 }, { ...x, key: "pe1:x4", setNumber: 4, weight: 85, reps: 10 }, f.rows[2]];
    const back = parsePortalDraft(portalDraftJson(f), rowsOfSession(exerciseSession))!;
    expect(new Set(keys(back.rows)).size).toBe(5);
    expect(back.rows.map((r) => [r.programExerciseId, r.setNumber, r.weight, r.reps])).toEqual([
      ["pe1", 1, 100, 6],
      ["pe1", 2, 100, 6],
      ["pe1", 3, 90, 8],
      ["pe1", 4, 85, 10],
      ["pe2", 1, "", 45],
    ]);
    expect(back.merged).toBe(false);
  });
});

describe("a hold the coach has turned into reps since", () => {
  test("the saved seconds reopen as seconds, and the log still saves", () => {
    const inReps: PortalSession = {
      ...exerciseSession,
      exercises: exerciseSession.exercises.map((e) => (e.id === "pe2" ? { ...e, prescribedSets: [{ setNumber: 1, type: "working", reps: 10, amrap: false, targetWeightKg: null }] } : e)),
    };
    const saved: PortalSession = {
      ...inReps,
      log: {
        id: "l1",
        loggedBy: "client",
        date: "2026-11-16",
        entry: { sets: [{ programExerciseId: "pe2", exerciseId: "ex-plank", setNumber: 1, type: "working", weightKg: null, reps: 300, rpe: null, asPlanned: false, timed: true }] } as never,
      },
    };
    const f = formOfSession(saved, "2026-11-16");
    expect(f.rows.find((r) => r.programExerciseId === "pe2")).toMatchObject({ timed: true, reps: 300 });
    expect(buildPortalLog(saved, f, true)).toMatchObject({ sets: 1 });
  });
});
