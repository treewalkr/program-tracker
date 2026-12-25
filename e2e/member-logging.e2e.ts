import { addDays, expect, test } from "./member";

test("sets added, removed and added again are still there after a reload, and save", async ({ member }) => {
  await member.open("Lower day");
  await member.button("Add a set").tap();
  await member.button("Add a set").tap();
  await member.button("Remove set 4").tap();
  await member.button("Add a set").tap();
  const added = member.page.getByRole("button", { name: /^Remove set \d$/ });
  await expect(added, "two added sets are on screen").toHaveCount(2);
  await member.cell("Back Squat Set 4, kg").fill("62.5");
  await member.cell("Back Squat Set 4, Reps").fill("6");
  await member.cell("Back Squat Set 5, kg").fill("65");
  await member.cell("Back Squat Set 5, Reps").fill("4");

  await member.page.reload();
  await member.expectForm("Lower day");
  await expect(added).toHaveCount(2);
  await expect(member.cell("Back Squat Set 4, kg")).toHaveValue("62.5");
  await expect(member.cell("Back Squat Set 5, Reps")).toHaveValue("4");

  await member.save();
  const { sets } = await member.log("Lower day");
  expect(sets).toHaveLength(7);
  expect(sets.filter((s) => s.setNumber > 3).map((s) => [s.setNumber, s.weightKg, s.reps])).toEqual([[4, 62.5, 6], [5, 65, 4]]);
});

test("a phone stuck on a draft with two sets under one key opens the session again", async ({ member }) => {
  await member.open("Lower day");
  await member.button("Add a set").tap();
  await member.button("Add a set").tap();
  // the draft an older version left behind: both added sets have the same key
  const breakDraft = () =>
    member.page.evaluate((sessionId) => {
      const key = Object.keys(localStorage).find((k) => k.startsWith("pt:portal-log-draft:") && k.endsWith(sessionId));
      const draft = key && JSON.parse(localStorage.getItem(key)!);
      const added = (draft?.rows ?? []).filter((r: { extra?: boolean }) => r.extra);
      if (!key || added.length !== 2) return false;
      for (const row of added) row.key = `${row.programExerciseId}:x5`;
      localStorage.setItem(key, JSON.stringify(draft));
      return true;
    }, member.sessionId("Lower day"));
  await expect.poll(breakDraft, "the draft is on the phone").toBe(true);

  await member.page.reload();
  await member.expectForm("Lower day");
  await expect(member.page.getByRole("button", { name: /^Remove set \d$/ })).toHaveCount(2);
  await member.save();
  expect((await member.log("Lower day")).sets).toHaveLength(5);
});

test("a five-minute hold saves as 300 seconds", async ({ member }) => {
  await member.open("Holds");
  await expect(member.cell("Plank Set 1, Seconds")).toHaveValue("300");
  await member.save();
  expect((await member.log("Holds")).sets.map((s) => s.reps)).toEqual([300, 300]);
});

test("clearing the date keeps the last one picked, and the session saves on it", async ({ member }) => {
  await member.open("Lower day");
  const date = member.page.getByLabel("Date", { exact: true });
  const picked = addDays(await date.inputValue(), -1);
  await date.fill(picked);
  const chip = member.page.getByText(/^Yesterday · /);
  await expect(chip).toBeVisible();

  await date.fill("");
  await expect(date).toHaveValue(picked);
  await expect(chip).toBeVisible();
  await member.save();
  expect((await member.log("Lower day")).date).toBe(picked);
});

test("a blank to-failure set asks for its reps and takes the member to it", async ({ member }) => {
  await member.open("Upper day");
  await expect(member.heading("Dumbbell Row")).toBeVisible();
  await member.button("Save session").tap();
  const ask = member.page.getByRole("alert").getByRole("button", { name: "1 set still needs its reps. Show me" });
  await expect(ask).toBeVisible();
  expect(await member.logs("Upper day")).toEqual([]);

  // Save goes to the set by itself; from another exercise, tapping the message does
  await member.button("Previous exercise").tap();
  await expect(member.heading("Dumbbell Row")).toBeVisible();
  await ask.tap();
  await expect(member.heading("Bench Press")).toBeVisible();
  const reps = member.cell("Bench Press Set 3, Reps");
  await expect(reps).toBeFocused();
  await reps.fill("11");
  await member.save();
  const maxSet = (await member.log("Upper day")).sets.find((s) => s.setNumber === 3);
  expect(maxSet).toMatchObject({ weightKg: 40, reps: 11 });
});

test("a cardio time that isn't a time stops the save; the corrected one is saved", async ({ member }) => {
  await member.open("Easy run");
  const time = member.page.getByRole("textbox", { name: "Time taken" });
  await time.fill("1:75");
  await member.page.getByRole("combobox", { name: "How hard, whole session (RPE)" }).tap();
  await member.page.getByRole("option", { name: "4", exact: true }).tap();
  await member.button("Save session").tap();
  await expect(member.page.getByRole("alert")).toContainText("We can't read the time.");
  expect(await member.logs("Easy run")).toEqual([]);

  await time.fill("35:10");
  await member.save();
  expect((await member.log("Easy run")).cardio?.durationSec).toBe(2110);
});
