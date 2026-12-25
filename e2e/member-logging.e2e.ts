import { expect, test } from "./member";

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
