import { describe, expect, test } from "bun:test";
import { addDays, localDateOf, MEMBER_EDIT_CLEARS_REVIEW, nowOfDate } from "@pt/shared";
import { nokClient } from "./data";
import { mockApi, mockState } from "./api";
import { EXPIRED_TOKEN, SIGNED_IN_TOKEN, mockCardioSince, mockPortalApi, mockPortalProgress, mockPortalWeek } from "./portal";
import { PortalDuplicateError } from "../portalTypes";

describe("mock portal (the demo client over the trainer mock)", () => {
  test("week: the active program's current and next week, nothing private", async () => {
    const dto = mockPortalWeek();
    expect(dto.program?.name).toBe("Sarcoplasmic Hypertrophy");
    const n = dto.currentWeek!;
    expect(n).toBeGreaterThanOrEqual(1);
    expect(dto.weeks.map((w) => [w.week, w.loggable])).toEqual([
      [n, true],
      [n + 1, false],
    ]);
    const json = JSON.stringify(dto);
    for (const leak of ["direction", "phasing", "limitations", "goals", "oneRepMaxes", "percent1rm", "role"]) {
      expect(json).not.toContain(`"${leak}"`);
    }
    const exerciseSession = dto.weeks[0].sessions.find((s) => s.kind === "exercises")!;
    expect(exerciseSession.exercises[0].exerciseName).not.toMatch(/^ex-/);
  });

  test("log → done as the client → shows in the trainer's logs → undo", async () => {
    const session = mockPortalWeek().weeks[0].sessions.find((s) => s.kind === "exercises" && !s.log)!;
    const ex = session.exercises[0];
    const saved = await mockPortalApi.log({
      programSessionId: session.id,
      date: localDateOf(Date.now()),
      sets: [{ programExerciseId: ex.id, exerciseId: ex.exerciseId, setNumber: 1, type: "working", reps: 8 }],
    });
    expect(saved.loggedBy).toBe("client");
    expect(mockPortalWeek().weeks[0].sessions.find((s) => s.id === session.id)!.log).toMatchObject({ id: saved.id, loggedBy: "client" });
    const trainerSees = await mockApi.sessionLogs("cl-nat");
    expect(trainerSees.find((l) => l.id === saved.id)?.loggedBy).toBe("client");

    await expect(
      mockPortalApi.log({ programSessionId: session.id, date: localDateOf(Date.now()), sets: [{ exerciseId: ex.exerciseId, setNumber: 1, type: "working", reps: 8 }] }),
    ).rejects.toBeInstanceOf(PortalDuplicateError);

    await mockPortalApi.deleteLog(saved.id);
    expect(mockPortalWeek().weeks[0].sessions.find((s) => s.id === session.id)!.log).toBeNull();
  });

  test("editing a log the coach reviewed keeps the coach's note on both sides; the mark follows D5", async () => {
    const session = mockPortalWeek().weeks[0].sessions.find((s) => s.kind === "exercises" && !s.log)!;
    const ex = session.exercises[0];
    const body = (reps: number) => ({
      programSessionId: session.id,
      date: localDateOf(Date.now()),
      sets: [{ programExerciseId: ex.id, exerciseId: ex.exerciseId, setNumber: 1, type: "working" as const, reps }],
    });
    const first = await mockPortalApi.log(body(8));
    await mockApi.reviewSessionLog(first.id, { reviewed: true, feedback: "Good depth" });

    const edited = await mockPortalApi.log({ ...body(9), onDuplicate: "replace" });
    const entry = mockPortalWeek().weeks[0].sessions.find((s) => s.id === session.id)!.log!.entry!;
    expect(entry.trainerFeedback).toBe("Good depth");
    expect(entry.reviewedAt === null).toBe(MEMBER_EDIT_CLEARS_REVIEW);
    const trainerSees = (await mockApi.sessionLogs("cl-nat")).find((l) => l.id === edited.id)!;
    expect(trainerSees.trainerFeedback).toBe("Good depth");
    expect(trainerSees.reviewedBy === null).toBe(MEMBER_EDIT_CLEARS_REVIEW);
    await mockPortalApi.deleteLog(edited.id);
  });

  test("a member's edit keeps how long the session took, unless it carries a new time, like the API", async () => {
    const session = mockPortalWeek().weeks[0].sessions.find((s) => s.kind === "exercises" && !s.log)!;
    const ex = session.exercises[0];
    const body = { programSessionId: session.id, date: localDateOf(Date.now()), sets: [{ programExerciseId: ex.id, exerciseId: ex.exerciseId, setNumber: 1, type: "working" as const, reps: 8 }] };
    const minutesOf = (id: string) => mockState.logs.find((l) => l.sessionLogId === id)?.durationMin;
    await mockPortalApi.log({ ...body, durationMin: 52 });
    const edited = await mockPortalApi.log({ ...body, onDuplicate: "replace" });
    expect(minutesOf(edited.id)).toBe(52);
    const timed = await mockPortalApi.log({ ...body, onDuplicate: "replace", durationMin: 61 });
    expect(minutesOf(timed.id)).toBe(61);
    await mockPortalApi.deleteLog(timed.id);
  });

  test("a session the coach logged reads back as a summary: figures and feedback, not the coach's notes", async () => {
    const dto = mockPortalWeek();
    const session = dto.weeks[0].sessions.find((s) => s.kind === "exercises" && !s.log)!;
    const program = mockState.programs.find((p) => p.id === dto.program!.id)!;
    const real = program.weeks.find((w) => w.week === dto.currentWeek)!.sessions.find((s) => s.name === session.name)!;
    const ex = session.exercises[0];
    const saved = await mockApi.logSession({
      clientId: "cl-nat",
      programId: program.id,
      programSessionId: real.id,
      date: localDateOf(Date.now()),
      notes: "coach only: watch the knee",
      perceivedEnergy: 3,
      sets: [{ programExerciseId: ex.id, exerciseId: ex.exerciseId, setNumber: 1, type: "working", weightKg: 90, reps: 6 }],
    });
    await mockApi.reviewSessionLog(saved.id, { reviewed: true, feedback: "Strong bar path." });
    const log = mockPortalWeek().weeks[0].sessions.find((s) => s.id === session.id)!.log!;
    expect(log.loggedBy).toBe("trainer");
    expect(log.entry).toMatchObject({
      sets: [{ programExerciseId: ex.id, setNumber: 1, weightKg: 90, reps: 6 }],
      notes: null,
      perceivedEnergy: null,
      trainerFeedback: "Strong bar path.",
    });
    // still the coach's: the member can neither replace nor remove it
    await expect(
      mockPortalApi.log({ programSessionId: session.id, date: localDateOf(Date.now()), onDuplicate: "replace", sets: [{ exerciseId: ex.exerciseId, setNumber: 1, type: "working", reps: 8 }] }),
    ).rejects.toBeInstanceOf(PortalDuplicateError);
    await expect(mockPortalApi.deleteLog(saved.id)).rejects.toBeDefined();
    mockState.logs = mockState.logs.filter((l) => l.sessionLogId !== saved.id);
  });

  test("a coach's log names the exercise swapped in and the one added on the day, like the API", async () => {
    const session = mockPortalWeek().weeks[0].sessions.find((s) => s.kind === "exercises" && !s.log)!;
    const slot = session.exercises.find((e) => e.block !== "prep")!;
    const program = mockState.programs.find((p) => p.clientId === "cl-nat" && p.status === "active")!;
    const real = program.weeks.flatMap((w) => w.sessions).find((x) => x.exercises.some((e) => e.id === slot.id))!;
    const sets = [{ programExerciseId: slot.id, exerciseId: "ex-rdl", setNumber: 1, type: "working" as const, reps: 8 }, { programExerciseId: null, exerciseId: "ex-plank", setNumber: 1, type: "working" as const, reps: 30 }];
    const saved = await mockApi.logSession({ clientId: "cl-nat", programId: program.id, programSessionId: real.id, date: localDateOf(Date.now()), sets });
    const entry = mockPortalWeek().weeks[0].sessions.find((s) => s.id === session.id)!.log!.entry!;
    expect(Object.keys(entry.exerciseNames!).sort()).toEqual(["ex-plank", "ex-rdl"]);
    expect(Object.values(entry.exerciseNames!).every((n) => !n.startsWith("ex-"))).toBe(true);
    await mockApi.deleteSessionLog(saved.id);
  });

  test("a stale replace (it names a log that's since been replaced) is a 409 with the newer log, like the API", async () => {
    const session = mockPortalWeek().weeks[0].sessions.find((s) => s.kind === "exercises" && !s.log)!;
    const ex = session.exercises[0];
    const body = (reps: number) => ({
      programSessionId: session.id,
      date: localDateOf(Date.now()),
      sets: [{ programExerciseId: ex.id, exerciseId: ex.exerciseId, setNumber: 1, type: "working" as const, reps }],
    });
    const first = await mockPortalApi.log(body(8));
    const resend = await mockPortalApi.log({ ...body(9), onDuplicate: "replace", expectedLogId: first.id });
    const late = await mockPortalApi.log({ ...body(7), onDuplicate: "replace", expectedLogId: first.id }).catch((e) => e);
    expect(late).toBeInstanceOf(PortalDuplicateError);
    expect((late as PortalDuplicateError).existing).toMatchObject({ id: resend.id, loggedBy: "client" });
    const log = mockPortalWeek().weeks[0].sessions.find((s) => s.id === session.id)!.log!;
    expect([log.id, log.entry?.sets[0].reps]).toEqual([resend.id, 9]);
    await mockPortalApi.deleteLog(resend.id);
  });

  test("over 200 only on a slot prescribed in seconds, for the member and the coach, like the API", async () => {
    const dto = mockPortalWeek();
    const session = dto.weeks[0].sessions.find((s) => !s.log && s.exercises.some((e) => e.block !== "prep" && e.prescribedSets[0]?.durationSeconds != null))!;
    const main = session.exercises.filter((e) => e.block !== "prep");
    const hold = main.find((e) => e.prescribedSets[0].durationSeconds != null)!;
    const lift = main.find((e) => e.prescribedSets[0].durationSeconds == null)!;
    const sets = (e: typeof hold, reps: number) => [{ programExerciseId: e.id, exerciseId: e.exerciseId, setNumber: 1, type: "working" as const, reps }];
    const date = localDateOf(Date.now());
    const program = mockState.programs.find((p) => p.id === dto.program!.id)!;
    const real = program.weeks.find((w) => w.week === dto.currentWeek)!.sessions.find((s) => s.name === session.name)!;
    const asMember = (e: typeof hold, reps: number) => mockPortalApi.log({ programSessionId: session.id, date, sets: sets(e, reps) });
    const asCoach = (e: typeof hold, reps: number) => mockApi.logSession({ clientId: "cl-nat", programId: program.id, programSessionId: real.id, date, sets: sets(e, reps) });
    for (const log of [asMember, asCoach]) {
      const refused = await log(lift, 300).then(() => null, (e) => e);
      expect(refused).toMatchObject({ status: 422, message: "invalid log" });
      expect(refused.issues.properties.sets.items[0].properties.reps.errors).toHaveLength(1);
      const saved = await log(hold, 300);
      mockState.logs = mockState.logs.filter((l) => l.sessionLogId !== saved.id);
    }
  });

  test("a client's low readiness and note show on the coach's Overview feed", async () => {
    const session = mockPortalWeek().weeks[0].sessions.find((s) => s.kind === "exercises" && !s.log)!;
    const ex = session.exercises[0];
    const saved = await mockPortalApi.log({
      programSessionId: session.id,
      date: localDateOf(Date.now()),
      readiness: { sleep: 1, soreness: 5 },
      notes: "Shoulder felt pinchy",
      sets: [{ programExerciseId: ex.id, exerciseId: ex.exerciseId, setNumber: 1, type: "working", reps: 8 }],
    });
    const feed = await mockApi.notifications();
    expect(feed.find((s) => s.kind === "low-readiness" && s.clientId === "cl-nat")?.evidence).toContain("sleep 1/5, soreness 5/5");
    expect(feed.find((s) => s.kind === "client-note" && s.clientId === "cl-nat")?.evidence).toContain("Shoulder felt pinchy");
    await mockPortalApi.deleteLog(saved.id);
  });

  test("a session with every exercise skipped saves as not done; one left out is a 422, like the API", async () => {
    const session = mockPortalWeek().weeks[0].sessions.find((s) => s.kind === "exercises" && !s.log && s.exercises.filter((e) => e.block !== "prep").length > 1)!;
    const flags = session.exercises.filter((e) => e.block !== "prep").map((e) => ({ programExerciseId: e.id, exerciseId: e.exerciseId, kind: "skipped" as const, reason: "pain" as const }));
    const body = { programSessionId: session.id, date: localDateOf(Date.now()), kind: "exercises" as const, sets: [] };
    await expect(mockPortalApi.log({ ...body, flags: flags.slice(1) })).rejects.toMatchObject({ status: 422 });
    await expect(mockPortalApi.log(body)).rejects.toMatchObject({ status: 422 });
    const saved = await mockPortalApi.log({ ...body, flags });
    expect(mockPortalWeek().weeks[0].sessions.find((s) => s.id === session.id)!.log).toMatchObject({ id: saved.id, skipped: true });
    await mockPortalApi.deleteLog(saved.id);
  });

  test("next week's sessions can't be logged", async () => {
    const next = mockPortalWeek().weeks[1].sessions[0];
    await expect(
      mockPortalApi.log({ programSessionId: next.id, date: localDateOf(Date.now()), sets: [] }),
    ).rejects.toMatchObject({ status: 422, message: "only this week's and last week's sessions can be logged" });
    // one the coach took out says so, like the API
    await expect(
      mockPortalApi.log({ programSessionId: "ps-gone", date: localDateOf(Date.now()), sets: [] }),
    ).rejects.toMatchObject({ status: 422, message: "this session isn't in your program any more" });
  });

  test("demo ids are stable: ps-nat-<n> this week, ps-nat-next-<n> next week", () => {
    const [now, next] = mockPortalWeek().weeks;
    expect(now.sessions.map((s) => s.id)).toEqual(now.sessions.map((_, i) => `ps-nat-${i + 1}`));
    expect(new Set(now.sessions.map((s) => s.id)).size).toBe(now.sessions.length);
    expect(next.sessions.every((s) => s.id.startsWith("ps-nat-next-"))).toBe(true);
    expect(mockPortalWeek().weeks[0].sessions.map((s) => s.id)).toEqual(now.sessions.map((s) => s.id));
  });

  test("demo states: no program yet, a week that started 3 days ago, a dead link", async () => {
    expect(mockPortalWeek(Date.now(), "empty")).toEqual({ program: null, currentWeek: null, weeks: [] });
    const today = localDateOf(Date.now());
    const mid = mockPortalWeek(Date.now(), "midweek").weeks[0];
    expect(mid.startDate < today).toBe(true);
    expect(await mockPortalApi.linkInfo(EXPIRED_TOKEN)).toBeNull();
    expect(await mockPortalApi.linkInfo("demo-nattapong")).toMatchObject({ trainerName: "Coach Ploy", signedIn: false });
    expect(await mockPortalApi.linkInfo(SIGNED_IN_TOKEN)).toMatchObject({ signedIn: true });
  });

  test("last-week demo: Week 1's unlogged sessions come as a separate loggable list, none in Week 1 itself", () => {
    // one clock for the whole test (the demo data is built from the real clock, so no fixed date)
    const now = Date.now();
    const today = localDateOf(now);
    const dto = mockPortalWeek(now, "lastweek");
    expect(dto.currentWeek).toBe(2);
    expect(dto.lastWeek).toMatchObject({ week: 1, loggable: true });
    expect(dto.lastWeek!.endDate < today).toBe(true);
    expect(dto.lastWeek!.sessions.length).toBeGreaterThan(0);
    expect(dto.lastWeek!.sessions.every((s) => s.log === null && /^ps-nat-last-\d+$/.test(s.id))).toBe(true);
    // the ordinary demo is in Week 1: nothing to catch up on
    expect(mockPortalWeek(now).lastWeek ?? null).toBeNull();
  });

  test("last-week demo: a session the member logs stays in the list with its log; the coach's leaves it", () => {
    const now = Date.now();
    const open = mockPortalWeek(now, "lastweek").lastWeek!.sessions;
    const program = mockState.programs.find((p) => p.id === mockPortalWeek(now, "lastweek").program!.id)!;
    const [a, b] = open.map((s) => program.weeks[0].sessions.find((x) => x.name === s.name)!);
    const log = (id: string, programSessionId: string, loggedBy: "client" | "trainer") =>
      ({ sessionLogId: id, clientId: program.clientId, programId: program.id, programSessionId, date: addDays(localDateOf(now), -3), kind: "exercises", loggedBy, sets: [] }) as unknown as (typeof mockState.logs)[number];
    const before = mockState.logs;
    mockState.logs = [...before, log("own", a.id, "client"), log("coach", b.id, "trainer")];
    try {
      const after = mockPortalWeek(now, "lastweek").lastWeek!.sessions;
      expect(after).toHaveLength(open.length - 1);
      expect(after.filter((s) => s.log).map((s) => [s.name, s.log!.id, s.log!.loggedBy])).toEqual([[a.name, "own", "client"]]);
    } finally {
      mockState.logs = before;
    }
  });

  test("the ended scenario sends endedOn, an empty current week and last week's leftovers", () => {
    const today = localDateOf(Date.now());
    const dto = mockPortalWeek(Date.now(), "ended");
    const written = dto.lastWeek!.week;
    expect(dto.endedOn).toBe(addDays(today, -2));
    expect(dto.currentWeek).toBe(written + 1);
    expect(dto.weeks.map((w) => [w.week, w.sessions.length, w.loggable])).toEqual([[written + 1, 0, true]]);
    expect(dto.lastWeek!.sessions.length).toBeGreaterThan(0);
    // no target after the end (Nat logged a 35-min run today): what was done only
    expect(dto.cardio).toMatchObject({ minutes: 35, ended: true });
    expect(mockPortalProgress(Date.now(), null, "ended").target).toMatchObject({ minutes: 35, ended: true });
    // the running demo has not ended
    expect(mockPortalWeek().endedOn).toBeNull();
    expect(mockPortalWeek().cardio?.ended).toBeUndefined();
  });

  test("this week's cardio counts from the block's weekday: literal dates for a block that starts Thu 3 Dec", () => {
    // A block of its own with fixed dates (the demo data moves with the clock).
    const pin = { ...mockState.programs.find((p) => p.status === "active")!, id: "pg-zz-pin", clientId: "cl-zz-pin", startsOn: "2026-12-03", activatedAt: "2026-12-03T02:00:00.000Z" };
    mockState.programs.push(pin);
    try {
      // in Week 1 (Tue 8 Dec): from Thursday, not this calendar week's Monday (7 Dec)
      expect(mockCardioSince("cl-zz-pin", nowOfDate("2026-12-08"))).toBe("2026-12-03");
      // in Week 2 (Mon 14 Dec): still from Thursday
      expect(mockCardioSince("cl-zz-pin", nowOfDate("2026-12-14"))).toBe("2026-12-10");
      // before Week 1 starts: Monday to Sunday
      expect(mockCardioSince("cl-zz-pin", nowOfDate("2026-12-02"))).toBe("2026-11-30");
    } finally {
      mockState.programs.splice(mockState.programs.indexOf(pin), 1);
    }
  });

  test("the week and progress demos both count from mockCardioSince", () => {
    const now = Date.now();
    const since = mockCardioSince(nokClient.id, now);
    expect(mockPortalProgress(now, null, "cardio").week.since).toBe(since);
    expect(mockPortalWeek(now, "cardio").cardio?.since).toBe(since);
  });

  test("cardio demo: Nok's intervals with bpm from her HR zones, nothing of the profile itself", () => {
    const dto = mockPortalWeek(Date.now(), "cardio");
    expect(dto.program?.name).toBe("General Fitness — 8 wk");
    const run = dto.weeks[0].sessions.find((s) => s.cardio?.intervals?.length)!;
    expect(run.id).toMatch(/^ps-nok-\d$/);
    const work = run.cardio!.intervals!.find((iv) => iv.type === "work")!;
    expect(work.hrZone).toBe(4);
    expect(work.hrBpm?.min).toBeGreaterThan(100);
    const json = JSON.stringify(dto);
    for (const leak of ["restingHr", "lthr", "method", "zones", "modalityId", "maxHrTestedOn"]) expect(json).not.toContain(`"${leak}"`);
  });

  test("cardio demo progress: this week, recent cardio with the coach's feedback, a Cooper trend", async () => {
    const p = await mockPortalApi.progress(null);
    expect(p).toEqual(mockPortalProgress(Date.now(), null, null));
    const nok = mockPortalProgress(Date.now(), null, "cardio");
    expect(nok.recent.length).toBeGreaterThan(3);
    expect(nok.recent.some((l) => l.trainerFeedback?.includes("Zone 2"))).toBe(true);
    expect(nok.vo2.protocol).toBe("cooper_12min");
    expect(nok.vo2.points.length).toBe(3);
    expect(nok.target?.unit).toBe("session_load");
  });

  test("settings: metric by default, a saved choice comes back, junk is refused", async () => {
    expect((await mockPortalApi.settings()).units).toEqual({ weight: "kg", distance: "km" });
    expect((await mockPortalApi.saveSettings({ weight: "lb", distance: "mi" })).units).toEqual({ weight: "lb", distance: "mi" });
    await expect(mockPortalApi.saveSettings({ weight: "stone", distance: "km" } as never)).rejects.toThrow();
  });
});
