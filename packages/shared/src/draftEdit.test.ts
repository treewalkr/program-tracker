import { describe, expect, test } from "bun:test";
import { AiProgramDraft, DraftWeek } from "./ai";
import {
  applyDraftEdit,
  canonicalDraft,
  canApplyDraftEdit,
  DraftEditError,
  DraftEditStale,
  DRAFT_UNDO_STALE,
  draftWeeksStamp,
  type DraftEditOp,
  DraftEditOps,
  draftEditNote,
  draftEditRevisionMessage,
  foldDraftEdit,
  parseDraftEditNote,
  parseDraftEditRevision,
  leaveSuperset,
  moveDraftExercise,
  moveToSession,
  sameDraft,
  supersetSelected,
  supersetWith,
  replaceWeeksOps,
} from "./draftEdit";
import { groupIssues } from "./groups";

const set = (n: number) => ({ setNumber: n, type: "working" as const, reps: 8, amrap: false });
const ex = (name: string, opts: { role?: string; group?: string; sets?: number } = {}) => ({
  exerciseName: name,
  prescribedSets: Array.from({ length: opts.sets ?? 3 }, (_, i) => set(i + 1)),
  ...(opts.role ? { role: opts.role } : {}),
  ...(opts.group ? { group: opts.group } : {}),
});
const exerciseSession = (name: string, exercises: ReturnType<typeof ex>[]) => ({ name, kind: "exercises" as const, exercises });

/** All accessory unless said otherwise, so role order never interferes. */
function draft(...sessions: ReturnType<typeof ex>[][]): AiProgramDraft {
  return {
    name: "Block",
    rationale: "",
    clientSummary: "",
    weeks: [{ week: 1, sessions: sessions.map((exs, i) => exerciseSession(`Day ${i + 1}`, exs)) }],
  } as AiProgramDraft;
}
const aux = (name: string, group?: string, sets?: number) => ex(name, { role: "accessory", group, sets });

/** "A·B·[C D]·E" — groups bracketed with their letter. */
function shape(d: AiProgramDraft, day = 1): string {
  const out: string[] = [];
  const l = d.weeks[0].sessions[day - 1].exercises;
  for (let i = 0; i < l.length; i++) {
    const g = l[i].group;
    if (!g) {
      out.push(l[i].exerciseName!);
      continue;
    }
    const m: string[] = [];
    while (i < l.length && l[i].group === g) m.push(l[i++].exerciseName!);
    i--;
    out.push(`${g}[${m.join(" ")}]`);
  }
  return out.join("·");
}

const r = (day: number, slot: number) => ({ day, slot });

// Session: P · Q · A[R S] · T
const base = () => draft([aux("P"), aux("Q"), aux("R", "A"), aux("S", "A"), aux("T")], [aux("X"), aux("Y")]);

describe("move", () => {
  test("ungrouped rows swap with an ungrouped neighbour", () => {
    const res = moveDraftExercise(base(), r(1, 2), "up");
    expect(shape(res.draft)).toBe("Q·P·A[R S]·T");
    expect(res.changes).toEqual(["moved Q up in Session 1"]);
    expect(res.changed).toBe(true);
  });

  test("an ungrouped row steps over a whole group, never into it", () => {
    expect(shape(moveDraftExercise(base(), r(1, 2), "down").draft)).toBe("P·A[R S]·Q·T");
    expect(shape(moveDraftExercise(base(), r(1, 5), "up").draft)).toBe("P·Q·T·A[R S]");
  });

  test("inside a group a member swaps with the next member", () => {
    expect(shape(moveDraftExercise(base(), r(1, 3), "down").draft)).toBe("P·Q·A[S R]·T");
    expect(shape(moveDraftExercise(base(), r(1, 4), "up").draft)).toBe("P·Q·A[S R]·T");
  });

  test("first member moving up leaves the group and steps over the row above; a two-member group dissolves", () => {
    const res = moveDraftExercise(base(), r(1, 3), "up");
    expect(shape(res.draft)).toBe("P·R·Q·S·T");
    expect(groupIssues(res.draft.weeks[0].sessions[0].exercises)).toEqual([]);
  });

  test("last member moving down leaves the group, a three-member group stays", () => {
    const d = draft([aux("P"), aux("R", "A"), aux("S", "A"), aux("U", "A"), aux("T")]);
    expect(shape(moveDraftExercise(d, r(1, 4), "down").draft)).toBe("P·A[R S]·T·U");
  });

  test("top of the session can't move up, bottom can't move down", () => {
    expect(moveDraftExercise(base(), r(1, 1), "up").changed).toBe(false);
    expect(moveDraftExercise(base(), r(1, 5), "down").changed).toBe(false);
    expect(canApplyDraftEdit(base(), { op: "move", refs: [r(1, 1)], dir: "up" })).toBe(false);
  });

  test("the trainer's order wins: a row moves up past a higher-ranked role", () => {
    const d = draft([ex("Squat", { role: "primary" }), ex("Curl", { role: "accessory" })]);
    const res = moveDraftExercise(d, r(1, 2), "up");
    expect(res.changed).toBe(true);
    expect(shape(res.draft)).toBe("Curl·Squat");
    expect(canApplyDraftEdit(d, { op: "move", refs: [r(1, 1)], dir: "down" })).toBe(true);
  });

  test("an AI draft is edited as shown (role-sorted), then stored in the trainer's order", () => {
    // Stored Str first; shown Primary first.
    const d = draft([ex("Lunge", { role: "strength" }), ex("Squat", { role: "primary" }), aux("Curl")]);
    expect(canApplyDraftEdit(d, { op: "move", refs: [r(1, 2)], dir: "up" })).toBe(false); // already on top as shown
    const res = moveDraftExercise(d, r(1, 2), "down");
    expect(shape(res.draft)).toBe("Lunge·Squat·Curl");
    expect(res.changed).toBe(true);
  });

  test("a trainer-ordered draft is edited as stored, Primary below Str", () => {
    const d = draft([ex("Lunge", { role: "strength" }), ex("Squat", { role: "primary" }), aux("Curl")]);
    const keep = { keepOrder: true };
    expect(canApplyDraftEdit(d, { op: "move", refs: [r(1, 2)], dir: "up" }, undefined, keep)).toBe(true);
    expect(canApplyDraftEdit(d, { op: "move", refs: [r(1, 1)], dir: "up" }, undefined, keep)).toBe(false);
    const res = moveDraftExercise(d, r(1, 2), "down", undefined, keep);
    expect(shape(res.draft)).toBe("Lunge·Curl·Squat");
    // A second edit keeps the first one's order.
    const again = moveDraftExercise(res.draft, r(1, 2), "up", undefined, keep);
    expect(shape(again.draft)).toBe("Curl·Lunge·Squat");
  });

  test("moving up past a superset steps over the whole group, across roles", () => {
    const d = draft([ex("Squat", { role: "primary", group: "A" }), aux("Curl", "A"), ex("Lunge", { role: "strength" })]);
    const res = moveDraftExercise(d, r(1, 3), "up", undefined, { keepOrder: true });
    expect(shape(res.draft)).toBe("Lunge·A[Squat Curl]");
  });

  test("several rows move together; a selected neighbour blocks", () => {
    const res = applyDraftEdit(base(), [{ op: "move", refs: [r(1, 2), r(1, 5)], dir: "up" }]);
    expect(shape(res.draft)).toBe("Q·P·T·A[R S]");
    expect(res.changes).toEqual(["moved Q, T up in Session 1"]);

    const blocked = applyDraftEdit(base(), [{ op: "move", refs: [r(1, 1), r(1, 2)], dir: "up" }]);
    expect(blocked.changed).toBe(false);
  });
});

describe("superset with a neighbour", () => {
  test("two ungrouped rows start a superset", () => {
    const res = supersetWith(base(), r(1, 2), "above");
    expect(shape(res.draft)).toBe("A[P Q]·B[R S]·T");
    expect(res.changes).toEqual(["superset A in Session 1: P + Q"]);
  });

  test("joining the group below makes a circuit", () => {
    const res = supersetWith(base(), r(1, 2), "below");
    expect(shape(res.draft)).toBe("P·A[Q R S]·T");
    expect(res.changes).toEqual(["circuit A in Session 1: Q + R + S"]);
  });

  test("a group's edge member switches to the neighbouring group; its old group dissolves", () => {
    const res = supersetWith(base(), r(1, 3), "above");
    expect(shape(res.draft)).toBe("P·A[Q R]·S·T");
  });

  test("set counts match the group's largest", () => {
    const d = draft([aux("P", undefined, 3), aux("Q", undefined, 5)]);
    const res = supersetWith(d, r(1, 1), "below");
    expect(res.draft.weeks[0].sessions[0].exercises.map((e) => e.prescribedSets.length)).toEqual([5, 5]);
  });

  test("no neighbour, or already together, is refused", () => {
    expect(() => supersetWith(base(), r(1, 1), "above")).toThrow(DraftEditError);
    expect(() => supersetWith(base(), r(1, 4), "above")).toThrow("already in that superset");
  });
});

describe("leave a superset", () => {
  test("the row lands right after its group; a one-member group dissolves", () => {
    const res = leaveSuperset(base(), r(1, 3));
    expect(shape(res.draft)).toBe("P·Q·S·R·T");
    expect(res.changes).toEqual(["took R out of superset A in Session 1"]);
  });

  test("a circuit keeps its other members", () => {
    const d = draft([aux("R", "A"), aux("S", "A"), aux("U", "A"), aux("T")]);
    expect(shape(leaveSuperset(d, r(1, 1)).draft)).toBe("A[S U]·R·T");
  });

  test("an ungrouped row is refused", () => {
    expect(() => leaveSuperset(base(), r(1, 1))).toThrow("not in a superset");
  });
});

describe("move to another session", () => {
  test("appends to the end, out of its group", () => {
    const res = moveToSession(base(), [r(1, 3)], 2);
    expect(shape(res.draft, 1)).toBe("P·Q·S·T");
    expect(shape(res.draft, 2)).toBe("X·Y·R");
    expect(res.changes).toEqual(["moved R to Session 2"]);
  });

  test("several rows, from several sessions, keep their order", () => {
    const res = moveToSession(base(), [r(2, 1), r(1, 1)], 2);
    expect(shape(res.draft, 2)).toBe("Y·P·X");
    expect(res.changes).toEqual(["moved P, X to Session 2"]);
  });

  test("the moved exercise stays at the end, whatever its role", () => {
    const d = draft([ex("Squat", { role: "primary" }), aux("Curl")], [aux("Row")]);
    const res = moveToSession(d, [r(1, 1)], 2);
    expect(res.draft.weeks[0].sessions[1].exercises.map((e) => e.exerciseName)).toEqual(["Row", "Squat"]);
  });

  test("never empties a session, and never lands in a cardio session", () => {
    expect(() => moveToSession(base(), [r(2, 1), r(2, 2)], 1)).toThrow("Session 2 would have no exercises");
    const d = base();
    d.weeks[0].sessions.push({ name: "Run", kind: "cardio", exercises: [], cardio: { modality: "run", durationMin: 30 } } as never);
    expect(() => moveToSession(d, [r(1, 1)], 3)).toThrow("cardio session");
  });
});

describe("superset the selected rows", () => {
  test("rows become adjacent at the first one's place", () => {
    const res = supersetSelected(base(), [r(1, 5), r(1, 1)]);
    expect(shape(res.draft)).toBe("A[P T]·Q·B[R S]");
    expect(res.changes).toEqual(["made superset A in Session 1: P + T"]);
  });

  test("never lands inside another group", () => {
    const d = draft([aux("R", "A"), aux("S", "A"), aux("U", "A"), aux("P"), aux("Q")]);
    // S is first; R and U stay together, so the new group goes after them.
    const res = supersetSelected(d, [r(1, 2), r(1, 5)]);
    expect(shape(res.draft)).toBe("A[R U]·B[S Q]·P");
  });

  test("three rows make a circuit", () => {
    expect(supersetSelected(base(), [r(1, 1), r(1, 2), r(1, 5)]).changes).toEqual([
      "made circuit A in Session 1: P + Q + T",
    ]);
  });

  test("needs two rows from one session", () => {
    expect(() => supersetSelected(base(), [r(1, 1), r(2, 1)])).toThrow("one session");
    expect(() => supersetSelected(base(), [r(1, 1), r(1, 1)])).toThrow("two or more");
  });
});

describe("draftWeeksStamp", () => {
  test("a week with non-uuid ids stamps the same before and after a DraftWeek read (kind and set defaults)", () => {
    // The demo's ids: the read only passes with uuid stand-ins, as the mock does.
    const raw = { week: 1, sessions: [{ name: "Lower", exercises: [{ exerciseId: "ex-rdl", exerciseName: "Romanian Deadlift", prescribedSets: [{ setNumber: 1, reps: 10, targetRpe: 7 }] }] }] };
    const toUuid = (v: unknown) => JSON.parse(JSON.stringify(v).replaceAll('"ex-rdl"', '"00000000-0000-4000-8000-00000000abcd"'));
    const read = JSON.parse(JSON.stringify(DraftWeek.parse(toUuid(raw))).replaceAll('"00000000-0000-4000-8000-00000000abcd"', '"ex-rdl"'));
    expect(read.sessions[0].kind).toBe("exercises");
    expect(draftWeeksStamp([raw])).toBe(draftWeeksStamp([read]));
  });
});

describe("undo", () => {
  const ops: DraftEditOp[] = [
    { op: "move", refs: [r(1, 2)], dir: "down" },
    { op: "superset", ref: r(1, 2), with: "below" },
    { op: "leave", ref: r(1, 3) },
    { op: "moveTo", refs: [r(1, 3), r(1, 1)], day: 2 },
    { op: "group", refs: [r(1, 1), r(1, 5)] },
  ];

  for (const op of ops) {
    test(`the inverse of ${op.op} restores the draft exactly`, () => {
      const before = base();
      before.weeks[0].sessions[0].exercises[0].prescribedSets.push(set(4)); // uneven sets, grown by a superset
      const res = applyDraftEdit(before, [op]);
      expect(res.changed).toBe(true);
      const undone = applyDraftEdit(res.draft, [res.inverse]);
      expect(undone.changed).toBe(true);
      expect(sameDraft(undone.draft, before)).toBe(true);
      expect(undone.changes).toEqual(["Undid: order and supersets put back"]);
    });
  }

  test("undoing the first edit of an AI draft puts back the role order it was shown in", () => {
    const before = draft([ex("Lunge", { role: "strength" }), ex("Squat", { role: "primary" }), aux("Curl")]);
    const res = moveDraftExercise(before, r(1, 3), "up");
    expect(shape(res.draft)).toBe("Squat·Curl·Lunge");
    const undone = applyDraftEdit(res.draft, [res.inverse], undefined, { keepOrder: true });
    expect(shape(undone.draft)).toBe("Squat·Lunge·Curl");
  });

  test("a request of several ops undoes as one", () => {
    const before = base();
    const res = applyDraftEdit(before, [
      { op: "moveTo", refs: [r(1, 1)], day: 2 },
      { op: "superset", ref: r(2, 3), with: "above" },
    ]);
    expect(res.changes).toEqual(["moved P to Session 2", "superset A in Session 2: Y + P"]);
    expect(sameDraft(applyDraftEdit(res.draft, [res.inverse]).draft, before)).toBe(true);
  });

  test("a restore must place every exercise once", () => {
    const d = base();
    const twice = { op: "restore" as const, sessions: [[{ from: r(1, 1), group: null, sets: 3 }, { from: r(1, 1), group: null, sets: 3 }], []] };
    expect(() => applyDraftEdit(d, [twice])).toThrow("listed twice");
    const missing = { op: "restore" as const, sessions: [[{ from: r(1, 1), group: null, sets: 3 }], [{ from: r(2, 1), group: null, sets: 3 }]] };
    expect(() => applyDraftEdit(d, [missing])).toThrow("every exercise");
  });
});

describe("refs and wording", () => {
  test("a stale ref is refused", () => {
    expect(() => moveDraftExercise(base(), r(1, 9), "up")).toThrow("no exercise at session 1, slot 9");
  });

  test("ops parse from JSON and bad ops are refused", () => {
    expect(DraftEditOps.safeParse([{ op: "move", refs: [r(1, 1)], dir: "up" }]).success).toBe(true);
    expect(DraftEditOps.safeParse([{ op: "move", refs: [r(0, 1)], dir: "up" }]).success).toBe(false);
    expect(DraftEditOps.safeParse([{ op: "rename", ref: r(1, 1) }]).success).toBe(false);
    expect(DraftEditOps.safeParse([]).success).toBe(false);
  });

  test("note and revision message", () => {
    const changes = ["moved Plank to Session 2", "superset A in Session 1: Box Jump + Plank"];
    expect(draftEditNote(3, changes)).toBe(
      "Edited the draft by hand (v3): moved Plank to Session 2; superset A in Session 1: Box Jump + Plank."
    );
    expect(draftEditRevisionMessage(changes)).toBe(
      "Edited by you: moved Plank to Session 2; superset A in Session 1: Box Jump + Plank"
    );
  });

  test("a long revision message is summarised as …and N more, and reads back", () => {
    const many = Array.from({ length: 12 }, (_, i) => `moved Exercise Number ${i + 1} to Session 2`);
    const msg = draftEditRevisionMessage(many);
    expect(msg.length).toBeLessThan(200);
    expect(msg).toMatch(/ …and \d+ more$/);
    const back = parseDraftEditRevision(msg);
    expect(back.changes.length + back.more).toBe(12);
    expect(back.changes[0]).toBe(many[0]);
    expect(draftEditRevisionMessage(back.changes, back.more)).toBe(msg);
    expect(parseDraftEditRevision("Edited by you: changes undone")).toEqual({ changes: [], more: 0 });
    expect(parseDraftEditRevision("Block plan edited by you")).toEqual({ changes: [], more: 0 });
  });

  test("notes read back, continued or undone", () => {
    expect(parseDraftEditNote(draftEditNote(4, ["a", "b"]))).toEqual({ version: 4, continued: false, changes: ["a", "b"] });
    const cont = draftEditNote(5, ["c"], { continued: true });
    expect(cont).toBe("Edited the draft by hand (v5, continued): c.");
    expect(parseDraftEditNote(cont)).toEqual({ version: 5, continued: true, changes: ["c"] });
    const undone = draftEditNote(5, ["c"], { undone: true });
    expect(undone).toBe("Edited the draft by hand (v5): changes undone, the draft is back to v4.");
    expect(parseDraftEditNote(undone)?.changes).toEqual([]);
    expect(parseDraftEditNote("Why is this better?")).toBeNull();
  });

  test("folding accumulates the label and the note", () => {
    const first = { revisionMessage: draftEditRevisionMessage(["a"]), note: draftEditNote(3, ["a"]) };
    const inPlace = foldDraftEdit({ version: 3, revisionMessage: first.revisionMessage, lastNote: first.note, changes: ["b"], same: false });
    expect(inPlace).toEqual({ revisionMessage: "Edited by you: a; b", note: "Edited the draft by hand (v3): a; b." });

    const after = foldDraftEdit({ version: 3, revisionMessage: inPlace.revisionMessage, lastNote: null, changes: ["c"], same: false });
    expect(after).toEqual({ revisionMessage: "Edited by you: a; b; c", note: "Edited the draft by hand (v3, continued): c." });

    const more = foldDraftEdit({ version: 3, revisionMessage: after.revisionMessage, lastNote: after.note, changes: ["d"], same: false });
    expect(more.note).toBe("Edited the draft by hand (v3, continued): c; d.");

    const undone = foldDraftEdit({ version: 3, revisionMessage: more.revisionMessage, lastNote: more.note, changes: ["Undid: order and supersets put back"], same: true });
    expect(undone).toEqual({
      revisionMessage: "Edited by you: changes undone",
      note: "Edited the draft by hand (v3, continued): changes undone, the draft is back to v2.",
    });
    // Editing on from "changes undone" starts a fresh list.
    expect(foldDraftEdit({ version: 3, revisionMessage: undone.revisionMessage, lastNote: undone.note, changes: ["e"], same: false })).toEqual({
      revisionMessage: "Edited by you: e",
      note: "Edited the draft by hand (v3, continued): e.",
    });
  });

  test("works on proxied drafts (Svelte $state), which structuredClone refuses", () => {
    const d = base();
    const proxied = new Proxy(d, {}) as AiProgramDraft;
    expect(() => structuredClone(proxied)).toThrow();
    expect(applyDraftEdit(proxied, [{ op: "leave", ref: r(1, 3) }]).changed).toBe(true);
  });

  test("the input draft is never mutated", () => {
    const d = base();
    const copy = structuredClone(d);
    applyDraftEdit(d, [{ op: "group", refs: [r(1, 1), r(1, 5)] }]);
    expect(d).toEqual(copy);
  });
});

describe("weeks", () => {
  const twoWeeks = (): AiProgramDraft => {
    const d = draft([aux("A"), aux("B")]);
    return { ...d, weeks: [d.weeks[0], { week: 2, sessions: structuredClone(d.weeks[0].sessions) }] };
  };

  test("an op edits only its week, and its undo names that week", () => {
    const d = twoWeeks();
    const res = applyDraftEdit(d, [{ op: "move", refs: [{ day: 1, slot: 2 }], dir: "up", week: 2 }]);
    expect(shape(res.draft)).toBe("A·B");
    expect(res.draft.weeks[1].sessions[0].exercises.map((e) => e.exerciseName)).toEqual(["B", "A"]);
    expect(res.changes[0]).toEndWith("(W2)");
    expect(res.inverse).toMatchObject({ op: "restore", week: 2 });
    const back = applyDraftEdit(res.draft, [res.inverse], undefined, { keepOrder: true });
    expect(back.draft.weeks[1].sessions[0].exercises.map((e) => e.exerciseName)).toEqual(["A", "B"]);
  });

  test("one request edits one week", () => {
    const d = twoWeeks();
    expect(() =>
      applyDraftEdit(d, [
        { op: "move", refs: [{ day: 1, slot: 2 }], dir: "up", week: 1 },
        { op: "move", refs: [{ day: 1, slot: 2 }], dir: "up", week: 2 },
      ])
    ).toThrow(DraftEditError);
  });
});

test("a locked week (the trainer's, in a fill) can't be edited", () => {
  const d = draft([aux("A"), aux("B")]);
  const locked: AiProgramDraft = { ...d, weeks: [{ ...d.weeks[0], locked: true }, { week: 2, sessions: structuredClone(d.weeks[0].sessions) }] };
  expect(() => applyDraftEdit(locked, [{ op: "move", refs: [{ day: 1, slot: 2 }], dir: "up", week: 1 }])).toThrow("week 1 is yours");
  expect(applyDraftEdit(locked, [{ op: "move", refs: [{ day: 1, slot: 2 }], dir: "up", week: 2 }]).changed).toBe(true);
});

describe("session blocks in hand edits", () => {
  const prep = (name: string, group?: string) => ({ ...aux(name, group), block: "prep" as const });
  const blocks = (d: AiProgramDraft, day = 1) => d.weeks[0].sessions[day - 1].exercises.map((e) => `${e.exerciseName}:${e.block ?? "-"}`).join(" ");

  test("move stays inside its block", () => {
    const d = draft([prep("Band"), aux("Squat"), aux("Row")]);
    expect(canApplyDraftEdit(d, { op: "move", refs: [{ day: 1, slot: 2 }], dir: "up" })).toBe(false);
    expect(canApplyDraftEdit(d, { op: "move", refs: [{ day: 1, slot: 1 }], dir: "down" })).toBe(false);
    expect(shape(moveDraftExercise(d, { day: 1, slot: 3 }, "up").draft)).toBe("Band·Row·Squat");
  });

  test("a superset never spans the blocks", () => {
    const d = draft([prep("Band"), aux("Squat"), aux("Row")]);
    expect(canApplyDraftEdit(d, { op: "superset", ref: { day: 1, slot: 2 }, with: "above" })).toBe(false);
    expect(canApplyDraftEdit(d, { op: "group", refs: [{ day: 1, slot: 1 }, { day: 1, slot: 2 }] })).toBe(false);
    expect(canApplyDraftEdit(d, { op: "group", refs: [{ day: 1, slot: 2 }, { day: 1, slot: 3 }] })).toBe(true);
  });

  test("block moves rows to the end of the other section, out of their superset; undo puts them back", () => {
    const d = draft([prep("Band", "A"), prep("Hip", "A"), aux("Squat"), aux("Plank")]);
    const toMain = applyDraftEdit(d, [{ op: "block", refs: [{ day: 1, slot: 1 }], to: "main" }]);
    expect(blocks(toMain.draft)).toBe("Hip:prep Squat:- Plank:- Band:-");
    expect(shape(toMain.draft)).toBe("Hip·Squat·Plank·Band");
    expect(toMain.changes).toEqual(["moved Band to main work in Session 1"]);
    const back = applyDraftEdit(toMain.draft, [toMain.inverse], undefined, { keepOrder: true });
    expect(blocks(back.draft)).toBe("Band:prep Hip:prep Squat:- Plank:-");

    const toPrep = applyDraftEdit(d, [{ op: "block", refs: [{ day: 1, slot: 4 }], to: "prep" }]);
    expect(blocks(toPrep.draft)).toBe("Band:prep Hip:prep Plank:prep Squat:-");
    expect(toPrep.changes).toEqual(["moved Plank to movement prep in Session 1"]);
  });

  test("block refuses to empty main work or overfill prep", () => {
    expect(canApplyDraftEdit(draft([prep("Band"), aux("Squat")]), { op: "block", refs: [{ day: 1, slot: 2 }], to: "prep" })).toBe(false);
    const full = draft([...Array.from({ length: 8 }, (_, i) => prep(`P${i}`)), aux("Squat"), aux("Row")]);
    expect(canApplyDraftEdit(full, { op: "block", refs: [{ day: 1, slot: 9 }], to: "prep" })).toBe(false);
    expect(canApplyDraftEdit(full, { op: "block", refs: [{ day: 1, slot: 1 }], to: "prep" })).toBe(false);
  });

  test("a row moved to another session lands in its main work", () => {
    const d = draft([prep("Band"), prep("Hip"), aux("Squat")], [aux("Bench")]);
    const out = moveToSession(d, [{ day: 1, slot: 1 }], 2);
    expect(blocks(out.draft, 2)).toBe("Bench:- Band:-");
    const legacy = draft([ex("CARs", { role: "movement_prep" }), aux("Squat")], [aux("Bench")]);
    expect(blocks(moveToSession(legacy, [{ day: 1, slot: 1 }], 2).draft, 2)).toBe("Bench:- CARs:main");
  });

  test("prep is listed first when the order is the trainer's", () => {
    const d = draft([aux("Squat"), prep("Band")]);
    expect(shape(applyDraftEdit(d, [{ op: "move", refs: [{ day: 1, slot: 1 }], dir: "down" }], undefined, { keepOrder: true }).draft)).toBe("Band·Squat");
  });
});

describe("content edits", () => {
  const prep = (name: string) => ({ ...aux(name), block: "prep" as const });
  const blocks = (d: AiProgramDraft, day = 1) => d.weeks[0].sessions[day - 1].exercises.map((e) => `${e.exerciseName}:${e.block ?? "-"}`).join(" ");
  const w = (n: number, sessions: AiProgramDraft["weeks"][number]["sessions"], extra: Partial<AiProgramDraft["weeks"][number]> = {}) => ({
    week: n,
    sessions: structuredClone(sessions),
    ...extra,
  });
  /** Three weeks of the same two sessions (Squat·Row, Bench), keepOrder so nothing re-sorts. */
  const block = (weeks = 3, extra: (n: number) => Partial<AiProgramDraft["weeks"][number]> = () => ({})): AiProgramDraft => {
    const d = draft([aux("Squat"), aux("Row")], [aux("Bench")]);
    return { ...d, weeks: Array.from({ length: weeks }, (_, i) => w(i + 1, d.weeks[0].sessions, extra(i + 1))) };
  };
  const names = (d: AiProgramDraft, week = 1, day = 1) => d.weeks[week - 1].sessions[day - 1].exercises.map((e) => e.exerciseName).join("·");
  const keep = { keepOrder: true };
  const heavy = (n: number) => Array.from({ length: n }, (_, i) => ({ setNumber: i + 1, type: "working" as const, reps: 6, amrap: false, targetWeightKg: 100, targetRpe: 8 }));
  /** Apply, then check the result passes the draft schema and its undo puts the input back. */
  function roundTrip(d: AiProgramDraft, ops: DraftEditOp[]) {
    const res = applyDraftEdit(d, ops, undefined, keep);
    expect(AiProgramDraft.safeParse(res.draft).success).toBe(true);
    expect(res.inverse.op).toBe("revert");
    const back = applyDraftEdit(res.draft, [res.inverse], undefined, keep);
    expect(sameDraft(back.draft, canonicalDraft(d, undefined, keep))).toBe(true);
    // Undo says it's an Undo, and what it put back, read from the weeks.
    expect(back.changes.length).toBeGreaterThan(0);
    for (const c of back.changes) expect(c).toStartWith("Undid: ");
    return res;
  }

  test("sets: count, reps, load and RPE, worded, with undo", () => {
    const res = roundTrip(draft([aux("Squat"), aux("Row")]), [{ op: "sets", ref: { day: 1, slot: 1 }, sets: heavy(4) }]);
    expect(res.draft.weeks[0].sessions[0].exercises[0].prescribedSets).toHaveLength(4);
    expect(res.changes).toEqual(["Squat: 4×6 @RPE 8 · 100 kg"]);
    expect(res.changed).toBe(true);
  });

  test("sets: 21 sets are refused; the same sets change nothing", () => {
    expect(DraftEditOps.safeParse([{ op: "sets", ref: { day: 1, slot: 1 }, sets: heavy(21) }]).success).toBe(false);
    expect(DraftEditOps.safeParse([{ op: "sets", ref: { day: 1, slot: 1 }, sets: heavy(20) }]).success).toBe(true);
    const d = draft([aux("Squat")]);
    expect(applyDraftEdit(d, [{ op: "sets", ref: { day: 1, slot: 1 }, sets: d.weeks[0].sessions[0].exercises[0].prescribedSets }]).changed).toBe(false);
  });

  test("sets: a new count in a superset is the group's rounds", () => {
    const d = draft([aux("A", "A"), aux("B", "A"), aux("C")]);
    const res = roundTrip(d, [{ op: "sets", ref: { day: 1, slot: 1 }, sets: heavy(5) }]);
    const l = res.draft.weeks[0].sessions[0].exercises;
    expect(l.map((e) => e.prescribedSets.length)).toEqual([5, 5, 3]);
    expect(groupIssues(l)).toEqual([]);
    const fewer = applyDraftEdit(d, [{ op: "sets", ref: { day: 1, slot: 2 }, sets: heavy(2) }]);
    expect(fewer.draft.weeks[0].sessions[0].exercises.map((e) => e.prescribedSets.length)).toEqual([2, 2, 3]);
  });

  test("swap keeps the sets; a name-only exercise drops the catalog id", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const d = draft([{ ...aux("Squat"), exerciseId: id } as ReturnType<typeof aux>, aux("Row")]);
    const res = roundTrip(d, [{ op: "swap", ref: { day: 1, slot: 1 }, exerciseName: "Box Squat" }]);
    const e = res.draft.weeks[0].sessions[0].exercises[0];
    expect(e).toMatchObject({ exerciseName: "Box Squat", prescribedSets: d.weeks[0].sessions[0].exercises[0].prescribedSets });
    expect(e.exerciseId).toBeUndefined();
    expect(res.changes).toEqual(["swapped Squat for Box Squat in Session 1"]);
    expect(() => applyDraftEdit(d, [{ op: "swap", ref: { day: 1, slot: 1 } }])).toThrow(DraftEditError);
  });

  test("add: to the end of main work or movement prep; limits hold", () => {
    const d = draft([prep("Band"), aux("Squat")]);
    const main = roundTrip(d, [{ op: "add", day: 1, exercise: { exerciseName: "Lunge", prescribedSets: heavy(3) } }]);
    expect(blocks(main.draft)).toBe("Band:prep Squat:- Lunge:-");
    expect(main.changes).toEqual(["added Lunge to Session 1"]);
    const p = roundTrip(d, [{ op: "add", day: 1, block: "prep", exercise: { exerciseName: "Hip", prescribedSets: heavy(1) } }]);
    expect(blocks(p.draft)).toBe("Band:prep Hip:prep Squat:-");
    expect(p.changes).toEqual(["added Hip to movement prep in Session 1"]);
    const full = draft(Array.from({ length: 20 }, (_, i) => aux(`M${i}`)));
    expect(() => applyDraftEdit(full, [{ op: "add", day: 1, exercise: { exerciseName: "X", prescribedSets: heavy(1) } }])).toThrow("more than 20");
  });

  test("remove: never the last exercise, nor the last main work", () => {
    const d = draft([aux("Squat"), aux("Row")]);
    const res = roundTrip(d, [{ op: "remove", ref: { day: 1, slot: 2 } }]);
    expect(names(res.draft)).toBe("Squat");
    expect(res.changes).toEqual(["removed Row from Session 1"]);
    expect(() => applyDraftEdit(draft([aux("Squat")]), [{ op: "remove", ref: { day: 1, slot: 1 } }])).toThrow("would have no exercises");
    expect(() => applyDraftEdit(draft([prep("Band"), aux("Squat")]), [{ op: "remove", ref: { day: 1, slot: 2 } }])).toThrow("no main work");
  });

  test("cue and role", () => {
    const d = draft([aux("Squat"), aux("Row")]);
    const cue = roundTrip(d, [{ op: "cue", ref: { day: 1, slot: 1 }, notes: "  Brace first " }]);
    expect(cue.draft.weeks[0].sessions[0].exercises[0].notes).toBe("Brace first");
    expect(cue.changes).toEqual(["Squat: cue “Brace first”"]);
    const role = roundTrip(d, [{ op: "role", ref: { day: 1, slot: 1 }, role: "primary" }]);
    expect(role.draft.weeks[0].sessions[0].exercises[0].role).toBe("primary");
    expect(role.changes).toEqual(["Squat: role Primary"]);
    expect(applyDraftEdit(d, [{ op: "role", ref: { day: 1, slot: 1 }, role: null }]).draft.weeks[0].sessions[0].exercises[0].role).toBeUndefined();
  });

  test("role: the note names the label, never its key; a trainer label reads its own name", () => {
    const d = draft([aux("Squat"), aux("Row")]);
    const prepRole = applyDraftEdit(d, [{ op: "role", ref: { day: 1, slot: 2 }, role: "movement_prep" }]);
    expect(prepRole.changes).toEqual(["Row: role Movement Prep"]);
    const key = "label:3f2b8c1e-1111-4111-8111-111111111111" as const;
    const labels = [{ key, rank: 5, name: "Speed work" }];
    expect(applyDraftEdit(d, [{ op: "role", ref: { day: 1, slot: 1 }, role: key }], labels).changes).toEqual(["Squat: role Speed work"]);
    expect(applyDraftEdit(d, [{ op: "role", ref: { day: 1, slot: 1 }, role: key }]).changes).toEqual(["Squat: role a label of yours"]);
  });

  test("role: Movement prep on the session's only main exercise is refused", () => {
    const d = draft([prep("Band"), aux("Squat")]);
    expect(() => applyDraftEdit(d, [{ op: "role", ref: { day: 1, slot: 2 }, role: "movement_prep" }])).toThrow("Session 1 would have no main work");
  });

  test("session: name, type, day and notes", () => {
    const res = roundTrip(draft([aux("Squat")]), [{ op: "session", day: 1, name: "Lower A", type: "Loaded strength", weekday: 1, notes: "Short on Fridays" }]);
    expect(res.draft.weeks[0].sessions[0]).toMatchObject({ name: "Lower A", type: "Loaded strength", weekday: 1, notes: "Short on Fridays" });
    expect(res.changes).toEqual(["renamed Session 1 to “Lower A”", "Session 1: type Loaded strength", "Session 1: Monday", "Session 1: note “Short on Fridays”"]);
  });

  test("add a cardio session, remove a session; a week keeps one and holds 14", () => {
    const d = draft([aux("Squat")]);
    const cardio = { modality: "Bike", durationMin: 30 };
    const res = roundTrip(d, [{ op: "addSession", session: { name: "Zone 2", kind: "cardio", cardio, exercises: [] } }]);
    expect(res.draft.weeks[0].sessions.map((s) => s.kind)).toEqual(["exercises", "cardio"]);
    expect(res.changes).toEqual(["added Cardio 1 “Zone 2”"]);
    const plain = applyDraftEdit(d, [{ op: "addSession", session: { name: "Cardio 1", kind: "cardio", cardio, exercises: [] } }]);
    expect(plain.changes).toEqual(["added Cardio 1"]);
    const parsed = DraftEditOps.safeParse([{ op: "addSession", session: { name: "Empty", kind: "exercises", exercises: [] } }]);
    expect(parsed.success).toBe(false);
    const gone = roundTrip(res.draft, [{ op: "removeSession", day: 2 }]);
    expect(gone.draft.weeks[0].sessions).toHaveLength(1);
    expect(() => applyDraftEdit(d, [{ op: "removeSession", day: 1 }])).toThrow("at least one session");
    const many = draft(...Array.from({ length: 14 }, (_, i) => [aux(`E${i}`)]));
    expect(() => applyDraftEdit(many, [{ op: "addSession", session: { name: "One more", kind: "cardio", cardio, exercises: [] } }])).toThrow("at most 14");
  });

  test("cardio: a cardio session's prescription; never on an exercise session", () => {
    const d = draft([aux("Squat")]);
    const withCardio = applyDraftEdit(d, [{ op: "addSession", session: { name: "Zone 2", kind: "cardio", cardio: { modality: "Bike" }, exercises: [] } }]).draft;
    const res = roundTrip(withCardio, [{ op: "cardio", day: 2, cardio: { modality: "Run", durationMin: 40 } }]);
    expect(res.draft.weeks[0].sessions[1].cardio).toMatchObject({ modality: "Run", durationMin: 40 });
    expect(res.changes).toEqual(["Cardio 1: Run 40 min"]);
    expect(applyDraftEdit(withCardio, [{ op: "cardio", day: 2, cardio: { modality: "Bike", durationMin: 45, hrZone: 2 } }]).changes).toEqual(["Cardio 1: Bike 45 min · zone 2"]);
    expect(() => applyDraftEdit(withCardio, [{ op: "cardio", day: 1, cardio: { modality: "Run" } }])).toThrow("not a cardio session");
  });

  test("forward: structure goes to later weeks, sets stay in their week; one undo reverts them all", () => {
    const d = block(3);
    const swap = roundTrip(d, [{ op: "swap", ref: { day: 1, slot: 1 }, exerciseName: "Box Squat", week: 2, forward: true }]);
    expect([1, 2, 3].map((n) => names(swap.draft, n))).toEqual(["Squat·Row", "Box Squat·Row", "Box Squat·Row"]);
    expect(swap.changes).toEqual(["swapped Squat for Box Squat in Session 1 (W2, W3)"]);
    expect(swap.inverse).toMatchObject({ op: "revert" });
    expect((swap.inverse as Extract<DraftEditOp, { op: "revert" }>).weeks.map((x) => x.week)).toEqual([2, 3]);

    const thisWeek = applyDraftEdit(d, [{ op: "swap", ref: { day: 1, slot: 1 }, exerciseName: "Box Squat", week: 2 }], undefined, keep);
    expect([1, 2, 3].map((n) => names(thisWeek.draft, n))).toEqual(["Squat·Row", "Box Squat·Row", "Squat·Row"]);
    expect(thisWeek.changes).toEqual(["swapped Squat for Box Squat in Session 1 (W2)"]);

    // Sets never go forward, even when asked.
    const sets = applyDraftEdit(d, [{ op: "sets", ref: { day: 1, slot: 1 }, sets: heavy(5), forward: true } as DraftEditOp], undefined, keep);
    expect(sets.draft.weeks.map((x) => x.sessions[0].exercises[0].prescribedSets.length)).toEqual([5, 3, 3]);

    const add = roundTrip(d, [{ op: "add", day: 2, exercise: { exerciseName: "Fly", prescribedSets: heavy(3) }, forward: true }]);
    expect([1, 2, 3].map((n) => names(add.draft, n, 2))).toEqual(["Bench·Fly", "Bench·Fly", "Bench·Fly"]);
    const rename = roundTrip(d, [{ op: "session", day: 2, name: "Upper", weekday: 3, forward: true }]);
    expect(rename.draft.weeks.map((x) => [x.sessions[1].name, x.sessions[1].weekday ?? null])).toEqual([["Upper", 3], ["Upper", null], ["Upper", null]]);
    const rm = roundTrip(d, [{ op: "removeSession", day: 2, forward: true }]);
    expect(rm.draft.weeks.map((x) => x.sessions.length)).toEqual([1, 1, 1]);
  });

  test("forward: a rename reaches only later weeks that still had the old name", () => {
    const d = block(3);
    d.weeks[2].sessions[1].name = "Deadlift day";
    const res = applyDraftEdit(d, [{ op: "session", day: 2, name: "Upper", forward: true }], undefined, keep);
    expect(res.draft.weeks.map((x) => x.sessions[1].name)).toEqual(["Upper", "Upper", "Deadlift day"]);
    expect(res.changes).toEqual(["renamed Session 2 to “Upper” (W1, W2)"]);
  });

  test("forward: a move between movement prep and main work reaches the later weeks, with one undo", () => {
    const d = block(3);
    const res = roundTrip(d, [{ op: "block", refs: [{ day: 1, slot: 2 }], to: "prep", forward: true }]);
    expect([1, 2, 3].map((n) => blocks({ ...res.draft, weeks: [res.draft.weeks[n - 1]] }))).toEqual(Array(3).fill("Row:prep Squat:-"));
    expect(res.changes).toEqual(["moved Row to movement prep in Session 1 (W1–W3)"]);
    // This week only: a restore, the later weeks untouched.
    const one = applyDraftEdit(d, [{ op: "block", refs: [{ day: 1, slot: 2 }], to: "prep" }], undefined, keep);
    expect(one.inverse.op).toBe("restore");
    expect(blocks({ ...one.draft, weeks: [one.draft.weeks[1]] })).toBe("Squat:- Row:-");
  });

  test("forward: an added exercise follows the block's progression", () => {
    const d: AiProgramDraft = {
      ...block(3),
      phasing: { plannedWeeks: 3, phase: "base", weeks: [{ week: 2, directive: "+intensity", progression: { kind: "kg", amount: 5 } }] },
    } as AiProgramDraft;
    const res = applyDraftEdit(d, [{ op: "add", day: 2, exercise: { exerciseName: "Fly", prescribedSets: heavy(3) }, forward: true }], undefined, keep);
    const kg = (n: number) => res.draft.weeks[n - 1].sessions[1].exercises[1].prescribedSets[0].targetWeightKg;
    expect([kg(1), kg(2), kg(3)]).toEqual([100, 105, 105]);
  });

  test("forward: A/B weeks only reach their letter; locked weeks are never touched or edited", () => {
    const ab = block(4, (n) => ({ rotation: n % 2 ? "A" : "B" }));
    const res = applyDraftEdit(ab, [{ op: "remove", ref: { day: 1, slot: 2 }, forward: true }], undefined, keep);
    expect([1, 2, 3, 4].map((n) => names(res.draft, n))).toEqual(["Squat", "Squat·Row", "Squat", "Squat·Row"]);
    expect(res.changes).toEqual(["removed Row from Session 1 (W1, W3)"]);

    const fill = block(3, (n) => (n === 2 ? { locked: true } : {}));
    const fwd = applyDraftEdit(fill, [{ op: "swap", ref: { day: 1, slot: 1 }, exerciseName: "Box Squat", forward: true }], undefined, keep);
    expect([1, 2, 3].map((n) => names(fwd.draft, n))).toEqual(["Box Squat·Row", "Squat·Row", "Box Squat·Row"]);
    expect(() => applyDraftEdit(fill, [{ op: "sets", ref: { day: 1, slot: 1 }, sets: heavy(4), week: 2 }])).toThrow("week 2 is yours");
    expect(() => applyDraftEdit(fill, [{ op: "revert", weeks: [fill.weeks[1]], expect: draftWeeksStamp([fill.weeks[1]]) }])).toThrow("week 2 is yours");
  });

  test("forward: a later week that would lose its last main work keeps it", () => {
    const d = block(2);
    d.weeks[1].sessions[0].exercises = [ex("Band", { role: "accessory" }), aux("Row")].map((e, i) => (i === 0 ? { ...e, block: "prep" as const } : e)) as AiProgramDraft["weeks"][number]["sessions"][number]["exercises"];
    const res = applyDraftEdit(d, [{ op: "remove", ref: { day: 1, slot: 2 }, forward: true }], undefined, keep);
    expect([names(res.draft, 1), names(res.draft, 2)]).toEqual(["Squat", "Band·Row"]);
  });

  test("revert is sent on its own and names weeks the draft has", () => {
    const d = block(2);
    expect(() => applyDraftEdit(d, [{ op: "revert", weeks: [{ ...d.weeks[0], week: 9 }], expect: "x" }])).toThrow("no week 9");
    expect(() =>
      applyDraftEdit(d, [
        { op: "revert", weeks: [d.weeks[0]], expect: "x" },
        { op: "remove", ref: { day: 1, slot: 1 } },
      ])
    ).toThrow("on its own");
  });

  test("revert: a stale undo is refused once the weeks changed again", () => {
    const d = block(2);
    const first = applyDraftEdit(d, [{ op: "sets", ref: { day: 1, slot: 1 }, sets: heavy(4) }], undefined, keep);
    const second = applyDraftEdit(first.draft, [{ op: "sets", ref: { day: 1, slot: 1 }, sets: heavy(5) }], undefined, keep);
    // The first edit's undo would wipe the second: refused as stale.
    expect(() => applyDraftEdit(second.draft, [first.inverse], undefined, keep)).toThrow(DraftEditStale);
    expect(() => applyDraftEdit(second.draft, [first.inverse], undefined, keep)).toThrow(DRAFT_UNDO_STALE);
    // Undo in order works: the second, then the first.
    const back = applyDraftEdit(second.draft, [second.inverse], undefined, keep);
    expect(applyDraftEdit(back.draft, [first.inverse], undefined, keep).draft.weeks[0].sessions[0].exercises[0].prescribedSets).toHaveLength(3);
    // A made-up stamp is stale too.
    const forged = { ...(first.inverse as Extract<DraftEditOp, { op: "revert" }>), expect: "0000000000000000" };
    expect(() => applyDraftEdit(first.draft, [forged], undefined, keep)).toThrow(DraftEditStale);
  });

  test("revert: two undos in a row work on a draft stored without the schema's defaults", () => {
    const d = block(2);
    // Stored before a default existed (or by the mock): sessions without `kind`.
    for (const w of d.weeks) for (const s of w.sessions) delete (s as { kind?: string }).kind;
    const first = applyDraftEdit(d, [{ op: "sets", ref: { day: 1, slot: 1 }, sets: heavy(4) }], undefined, keep);
    const second = applyDraftEdit(first.draft, [{ op: "sets", ref: { day: 1, slot: 1 }, sets: heavy(5) }], undefined, keep);
    // An undo crosses the wire through the op schema, which fills the defaults in.
    const wire = (op: DraftEditOp) => DraftEditOps.parse([op])[0];
    const back = applyDraftEdit(second.draft, [wire(second.inverse)], undefined, keep);
    const start = applyDraftEdit(back.draft, [wire(first.inverse)], undefined, keep);
    expect(start.draft.weeks[0].sessions[0].exercises[0].prescribedSets).toHaveLength(3);
  });

  test("revert: only the weeks the edit changed, and only content any edit could make", () => {
    const d = block(2);
    const res = applyDraftEdit(d, [{ op: "sets", ref: { day: 1, slot: 1 }, sets: heavy(4) }], undefined, keep);
    const inv = res.inverse as Extract<DraftEditOp, { op: "revert" }>;
    expect(inv.weeks.map((w) => w.week)).toEqual([1]);
    const revert = (weeks: AiProgramDraft["weeks"]) => applyDraftEdit(res.draft, [{ op: "revert", weeks, expect: draftWeeksStamp(canonicalDraft(res.draft, undefined, keep).weeks.filter((w) => weeks.some((x) => x.week === w.week))) }], undefined, keep);
    // Week 2 was never touched: an undo can't list it.
    expect(() => revert([inv.weeks[0], res.draft.weeks[1]])).toThrow("week 2 is already like that");
    // A session left without main work.
    const prepOnly = structuredClone(inv.weeks[0]);
    prepOnly.sessions[0].exercises = prepOnly.sessions[0].exercises.map((e) => ({ ...e, block: "prep" as const }));
    expect(() => revert([prepOnly])).toThrow("no main work");
    // Exercises in a cardio session.
    const cardio = structuredClone(inv.weeks[0]);
    cardio.sessions[1] = { ...cardio.sessions[1], kind: "cardio", cardio: { modality: "Bike" } };
    expect(() => revert([cardio])).toThrow("is a cardio session");
    // The honest undo still applies.
    expect(revert([inv.weeks[0]]).draft.weeks[0].sessions[0].exercises[0].prescribedSets).toHaveLength(3);
  });

  test("a mixed request (move, then sets) undoes with one revert", () => {
    const d = draft([aux("Squat"), aux("Row")]);
    const res = roundTrip(d, [
      { op: "move", refs: [{ day: 1, slot: 2 }], dir: "up" },
      { op: "sets", ref: { day: 1, slot: 1 }, sets: heavy(2) },
    ]);
    expect(names(res.draft)).toBe("Row·Squat");
    expect(res.changes).toEqual(["moved Row up in Session 1", "Row: 2×6 @RPE 8 · 100 kg"]);
  });
});

describe("replaceWeeksOps: whole weeks set by hand", () => {
  const keep = { keepOrder: true };
  const threeWeeks = (): AiProgramDraft => {
    const d = draft([aux("Squat"), aux("Row")]);
    const heavier = structuredClone(d.weeks[0].sessions);
    heavier[0].exercises[0].prescribedSets = Array.from({ length: 5 }, (_, i) => set(i + 1));
    return { ...d, weeks: [{ week: 1, sessions: heavier }, { week: 2, sessions: structuredClone(d.weeks[0].sessions) }, { week: 3, sessions: structuredClone(d.weeks[0].sessions) }] };
  };

  test("copying week 1 onto 2 and 3 sends one revert and names what changed, weeks with the same changes on one line", () => {
    const d = threeWeeks();
    const ops = replaceWeeksOps(d, [2, 3].map((week) => ({ week, sessions: structuredClone(d.weeks[0].sessions) })), undefined, keep)!;
    expect(ops).toHaveLength(1);
    const res = applyDraftEdit(d, ops, undefined, keep);
    expect(res.draft.weeks[2].sessions[0].exercises[0].prescribedSets).toHaveLength(5);
    expect(res.changes).toEqual(["W2, W3: Squat: 5×8"]);
    // Its Undo puts both weeks back, worded as an Undo; the copy itself isn't one.
    const back = applyDraftEdit(res.draft, [res.inverse], undefined, keep);
    expect(sameDraft(back.draft, canonicalDraft(d, undefined, keep))).toBe(true);
    expect(back.changes).toEqual(["Undid: W2, W3 Squat 5×8 → 3×8"]);
  });

  test("every Undo is worded as one, the same way for a prescription, a swap and a move", () => {
    const d = threeWeeks();
    const rdl = (reps: number, rpe: number) => [1, 2, 3].map((n) => ({ setNumber: n, type: "working" as const, reps, amrap: false, targetRpe: rpe }));
    const two = { ...d, weeks: d.weeks.map((w) => ({ ...w, sessions: [exerciseSession("Lower", [ex("Romanian Deadlift"), aux("Row")])] })) } as AiProgramDraft;
    two.weeks.forEach((w) => (w.sessions[0].exercises[0].prescribedSets = rdl(8, 7)));
    const edit = applyDraftEdit(two, [{ op: "sets", ref: r(1, 1), sets: rdl(10, 7), week: 1 }], undefined, keep);
    expect(applyDraftEdit(edit.draft, [edit.inverse], undefined, keep).changes).toEqual(["Undid: W1 Romanian Deadlift 3×10 @RPE 7 → 3×8 @RPE 7"]);
    const swap = applyDraftEdit(two, [{ op: "swap", ref: r(1, 2), exerciseName: "Pull-up", week: 1 }], undefined, keep);
    expect(applyDraftEdit(swap.draft, [swap.inverse], undefined, keep).changes).toEqual(["Undid: W1 Pull-up → Row"]);
    const move = applyDraftEdit(two, [{ op: "move", refs: [r(1, 2)], dir: "up", week: 1 }], undefined, keep);
    expect(applyDraftEdit(move.draft, [move.inverse], undefined, keep).changes).toEqual(["Undid: W1 order and supersets put back"]);
  });

  test("many changes in a week are counted with the first exercises named, not spelled out", () => {
    const d = draft([aux("Squat"), aux("Row"), aux("Curl"), aux("Press")]);
    const next = structuredClone(d.weeks[0].sessions);
    for (const e of next[0].exercises) e.prescribedSets = Array.from({ length: 5 }, (_, i) => set(i + 1));
    const res = applyDraftEdit(d, replaceWeeksOps(d, [{ week: 1, sessions: next }], undefined, keep)!, undefined, keep);
    expect(res.changes).toEqual(["4 changes: Squat, Row, Curl and more"]);
  });

  test("weeks already like that, locked weeks and missing weeks are left out; nothing to send is null", () => {
    const d = threeWeeks();
    const locked: AiProgramDraft = { ...d, weeks: [d.weeks[0], { ...d.weeks[1], locked: true }, d.weeks[2]] };
    const same = { week: 3, sessions: structuredClone(d.weeks[2].sessions) };
    expect(replaceWeeksOps(locked, [{ week: 2, sessions: structuredClone(d.weeks[0].sessions) }, same, { week: 9, sessions: [] }], undefined, keep)).toBeNull();
    const ops = replaceWeeksOps(locked, [{ week: 3, sessions: structuredClone(d.weeks[0].sessions) }], undefined, keep)!;
    expect((ops[0] as Extract<DraftEditOp, { op: "revert" }>).weeks.map((w) => w.week)).toEqual([3]);
  });
});
