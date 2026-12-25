import type { ProgramWeek } from "../packages/shared/src";
import { addDays, expect, test, type SavedLog } from "./member";

/** What was logged, set by set, without the ids a new save gives the rows. */
const setsOf = (log: SavedLog) =>
  log.sets
    .map(({ programExerciseId, exerciseId, setNumber, type, weightKg, reps, rpe, asPlanned }) => ({ programExerciseId, exerciseId, setNumber, type, weightKg, reps, rpe, asPlanned }))
    .sort((a, b) => a.programExerciseId.localeCompare(b.programExerciseId) || a.setNumber - b.setNumber);

test("editing only the note keeps every set and the session's duration", async ({ member }) => {
  await member.open("Lower day");
  await member.cell("Back Squat Set 1, kg").fill("57.5");
  await member.button("Log RPE too").tap();
  await member.cell("Back Squat Set 1, RPE").fill("8.5");
  await member.button("Set 2 missed").tap();
  await member.startedAgo("Lower day", 42);
  await member.save();
  const before = await member.log("Lower day");
  expect(before.durationMin).toBe(42);
  expect(before.sets).toHaveLength(4);

  await member.open("Lower day");
  await expect(member.page.getByText(/^You logged this on /)).toBeVisible();
  await member.note.fill("Left knee felt stiff");
  // long enough to count as a session, were this one
  await member.startedAgo("Lower day", 12);
  await member.save();
  const after = await member.log("Lower day");
  expect(after.notes).toBe("Left knee felt stiff");
  expect(setsOf(after)).toEqual(setsOf(before));
  expect(after.durationMin).toBe(42);
});

test("a session with every exercise skipped saves as not done and isn't counted", async ({ member }) => {
  await member.open("Lower day");
  await member.button("Skip or pain?").tap();
  await member.button("Skip exercise").tap();
  await member.page.getByRole("button", { name: "Next exercise", exact: true }).tap();
  await member.button("Skip or pain?").tap();
  await member.button("Skip exercise").tap();
  await member.button("Save as not done").tap();
  await expect(member.heading("Noted as not done")).toBeVisible();
  const log = await member.log("Lower day");
  expect(log.sets).toEqual([]);
  expect(log.flags?.map((f) => f.kind)).toEqual(["skipped", "skipped"]);

  await member.page.getByRole("link", { name: "Back to this week" }).tap();
  await expect(member.page.getByText("0 of 4 done", { exact: true })).toBeVisible();
});

test("last week's session saves, reopens and takes a correction", async ({ member }) => {
  await member.open("Lower day", { when: "last week" });
  const date = member.page.getByLabel("Date", { exact: true });
  await expect(date, "starts on the last day of last week").toHaveValue(addDays(member.startsOn, 6));
  // another day, so a correction that went back to the first one would show
  const picked = addDays(member.startsOn, 4);
  await date.fill(picked);
  await member.save();
  const before = await member.log("Lower day", "last week");
  expect(before.date).toBe(picked);

  await member.open("Lower day", { when: "last week" });
  await member.note.fill("Did this one on Sunday");
  await member.save();
  const after = await member.log("Lower day", "last week");
  expect(after.notes).toBe("Did this one on Sunday");
  expect(setsOf(after)).toEqual(setsOf(before));
  expect(after.date).toBe(picked);
});

test("a weight typed in pounds reads the same after a reload and saves in kg", async ({ member }) => {
  await member.page.goto("/en/me/settings");
  await member.page.getByRole("radiogroup", { name: "Weight" }).getByRole("radio", { name: "lb" }).tap();
  await expect(member.page.getByText("Saved.", { exact: true })).toBeVisible();

  await member.open("Lower day");
  const weight = member.cell("Back Squat Set 1, lb");
  await weight.fill("12");
  await member.page.reload();
  await member.expectForm("Lower day");
  await expect(weight).toHaveValue("12");
  await member.save();
  // the pull-ups have no weight
  const squat = (await member.log("Lower day")).sets.find((s) => s.setNumber === 1 && s.weightKg != null);
  expect(squat?.weightKg).toBeCloseTo(5.44, 2);
});

test("in Thai, a refused save says why in Thai and a valid one is confirmed", async ({ member }) => {
  await member.open("Upper day", { lang: "th" });
  await member.button("บันทึกเซสชัน").tap();
  await expect(member.page.getByRole("alert")).toHaveText("ยังไม่ได้ใส่จำนวนครั้ง 1 เซต · ดูเลย");
  await member.cell("Bench Press เซต 3, ครั้ง").fill("11");
  await member.button("บันทึกเซสชัน").tap();
  await expect(member.heading("บันทึกแล้ว เยี่ยมมาก")).toBeVisible();
  expect((await member.log("Upper day")).sets).toHaveLength(7);
});

test("after the coach swaps one exercise and removes another, editing the note keeps every set under its own exercise", async ({ member, coach }) => {
  await member.open("Upper day");
  await member.button("Next exercise").tap();
  await member.cell("Bench Press Set 3, Reps").fill("11");
  await member.save();
  const before = await member.log("Upper day");

  const exerciseId = await coach.exerciseIds();
  const program = await coach.call<{ version: number; weeks: ProgramWeek[] }>("GET", `/programs/${member.programId}`);
  const session = program.weeks.flatMap((w) => w.sessions).find((s) => s.id === member.sessionId("Upper day"))!;
  const [row, bench] = session.exercises;
  session.exercises = [{ ...row, exerciseId: exerciseId("Leg Press") }, bench];
  await coach.call("PUT", `/programs/${member.programId}`, { weeks: program.weeks, baseVersion: program.version });

  await member.open("Upper day");
  await expect(member.page.getByText("Your coach has since changed Dumbbell Row to Leg Press. What you logged stays as it was.")).toBeVisible();
  await member.note.fill("Rows felt good");
  await member.save();
  const after = await member.log("Upper day");
  expect(after.notes).toBe("Rows felt good");
  expect(setsOf(after)).toEqual(setsOf(before));
});
