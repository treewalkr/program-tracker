import { beforeEach, describe, expect, test } from "bun:test";
import { mockAdminApi, resetMockTrainers } from "./admin";

describe("demo trainer accounts", () => {
  beforeEach(resetMockTrainers);

  test("every row carries its platform role", async () => {
    const rows = await mockAdminApi.trainers();
    expect(rows.find((r) => r.isAdmin)?.platformRole).toBe("admin");
    expect(rows.map((r) => r.platformRole)).toEqual(expect.arrayContaining(["support", null]));
  });

  test("a role is granted and cleared; the admin account's never changes", async () => {
    const kai = (await mockAdminApi.trainers()).find((r) => r.name === "Kai Tan")!;
    expect((await mockAdminApi.setRole(kai.id, "support")).platformRole).toBe("support");
    expect((await mockAdminApi.trainers()).find((r) => r.id === kai.id)?.platformRole).toBe("support");
    expect((await mockAdminApi.setRole(kai.id, null)).platformRole).toBeNull();
    const you = (await mockAdminApi.trainers()).find((r) => r.isAdmin)!;
    expect(mockAdminApi.setRole(you.id, "support")).rejects.toThrow("role can't be changed");
  });

  test("add, turn access off and on, and remove an unused invite", async () => {
    const added = await mockAdminApi.addTrainer({ name: "Ann", email: "Ann@demo.test" });
    expect(added).toMatchObject({ access: "invited", email: "ann@demo.test", platformRole: null });
    expect((await mockAdminApi.updateTrainer(added.id, { disabled: true })).access).toBe("disabled");
    expect((await mockAdminApi.updateTrainer(added.id, { disabled: false })).access).toBe("invited");
    await mockAdminApi.removeTrainer(added.id);
    expect((await mockAdminApi.trainers()).some((r) => r.id === added.id)).toBe(false);
  });
});

describe("demo trainer features", () => {
  beforeEach(resetMockTrainers);

  test("the list carries each row's overrides; Kai starts with paste import off", async () => {
    const rows = await mockAdminApi.trainers();
    expect(rows.find((r) => r.id === "mock-t-kai")?.featureOverrides).toEqual({ imports: "off" });
    expect(rows.find((r) => r.id === "mock-t-sue")?.featureOverrides).toEqual({});
  });

  test("set and clear an override in memory, with the API's value check", async () => {
    const kai = await mockAdminApi.trainerFeatures("mock-t-kai");
    expect(kai.features.find((f) => f.feature === "imports")).toMatchObject({ value: "off", override: "off", global: "on" });
    const pilot = await mockAdminApi.setTrainerFeature("mock-t-sue", "plan_chat", "both");
    expect(pilot.features.find((f) => f.feature === "plan_chat")).toMatchObject({ value: "both", override: "both", global: "off" });
    const back = await mockAdminApi.setTrainerFeature("mock-t-kai", "imports", null);
    expect(back.features.find((f) => f.feature === "imports")).toMatchObject({ value: "on", override: null });
    expect((await mockAdminApi.trainers()).find((r) => r.id === "mock-t-kai")?.featureOverrides).toEqual({});
    expect(mockAdminApi.setTrainerFeature("mock-t-kai", "imports", "both")).rejects.toThrow("imports takes off, on");
  });
});

describe("demo teams", () => {
  beforeEach(resetMockTrainers);
  const row = async (id: string) => (await mockAdminApi.trainers()).find((r) => r.id === id)!;

  test("Kai owns Kai's Studio; Mia coaches in it and Lee works only in it", async () => {
    expect(await row("mock-t-kai")).toMatchObject({ teamName: "Kai's Studio", memberOnly: false, teams: [] });
    expect((await row("mock-t-mia")).teams).toEqual([{ workspaceId: "mock-t-kai", role: "coach", invited: false }]);
    expect(await row("mock-t-lee")).toMatchObject({ memberOnly: true, teams: [{ workspaceId: "mock-t-kai", role: "coach" }] });
  });

  test("make a team, add an existing trainer and someone new team-only, then remove and dissolve", async () => {
    await mockAdminApi.setTeam("mock-t-mo", "Mo's Gym");
    let rows = await mockAdminApi.addMember("mock-t-mo", { trainerId: "mock-t-mia", role: "coach", memberOnly: false });
    expect(rows.find((r) => r.id === "mock-t-mia")?.teams).toHaveLength(2);
    rows = await mockAdminApi.addMember("mock-t-mo", { name: "Ann Lim", email: "ann@demo.test", role: "coach", memberOnly: true });
    const ann = rows.find((r) => r.email === "ann@demo.test")!;
    expect(ann).toMatchObject({ memberOnly: true, access: "invited", teams: [{ workspaceId: "mock-t-mo", role: "coach" }] });
    expect(mockAdminApi.setTeam("mock-t-mo", null)).rejects.toThrow("remove the team's members or invites first");
    expect((await mockAdminApi.removeMember("mock-t-mo", "mock-t-mia")).lockedOut).toBe(false);
    // team-only and in no team now: locked out until added again or made a regular trainer
    expect((await mockAdminApi.removeMember("mock-t-mo", ann.id)).lockedOut).toBe(true);
    expect((await mockAdminApi.updateTrainer(ann.id, { memberOnly: false })).memberOnly).toBe(false);
    rows = await mockAdminApi.setTeam("mock-t-mo", null);
    expect(rows.find((r) => r.id === "mock-t-mo")?.teamName).toBeNull();
  });

  test("the API's refusals: a member is a coach or an assistant, team-only needs a team and no clients of their own", async () => {
    expect(mockAdminApi.addMember("mock-t-kai", { trainerId: "mock-t-mo", role: "owner" as never, memberOnly: false })).rejects.toThrow("coach or an assistant");
    expect(mockAdminApi.setMemberRole("mock-t-kai", "mock-t-mia", "owner" as never)).rejects.toThrow("coach or an assistant");
    expect(mockAdminApi.addMember("mock-t-kai", { trainerId: "mock-t-mia", role: "coach", memberOnly: false })).rejects.toThrow("already in this team");
    expect(mockAdminApi.addMember("mock-t-mo", { trainerId: "mock-t-mia", role: "coach", memberOnly: false })).rejects.toThrow("make this account a team first");
    expect(mockAdminApi.updateTrainer("mock-t-mia", { memberOnly: true })).rejects.toThrow("clients of their own");
    expect(mockAdminApi.updateTrainer("mock-t-mo", { memberOnly: true })).rejects.toThrow("add them to a team first");
    expect(mockAdminApi.setRole("mock-t-lee", "support")).rejects.toThrow("platform role");
    expect(mockAdminApi.setTeam("mock-t-lee", "Lee's")).rejects.toThrow("can't own a team");
  });

  test("platform accounts own teams but never join one; nobody adds themself; no role for a member", async () => {
    expect(mockAdminApi.addMember("mock-t-kai", { trainerId: "mock-t-you", role: "coach", memberOnly: false })).rejects.toThrow("yourself");
    expect(mockAdminApi.addMember("mock-t-kai", { trainerId: "mock-t-sue", role: "coach", memberOnly: false })).rejects.toThrow("can't join a team");
    expect(mockAdminApi.setRole("mock-t-mia", "support")).rejects.toThrow("remove them from the team first");
    expect((await mockAdminApi.setTeam("mock-t-sue", "Sue's Desk")).find((r) => r.id === "mock-t-sue")?.teamName).toBe("Sue's Desk");
  });

  test("an assistant joins and changes role like a coach", async () => {
    let rows = await mockAdminApi.addMember("mock-t-kai", { trainerId: "mock-t-mo", role: "assistant", memberOnly: false });
    expect(rows.find((r) => r.id === "mock-t-mo")?.teams).toEqual([{ workspaceId: "mock-t-kai", role: "assistant", invited: false }]);
    rows = await mockAdminApi.setMemberRole("mock-t-kai", "mock-t-mia", "assistant");
    expect(rows.find((r) => r.id === "mock-t-mia")?.teams).toEqual([{ workspaceId: "mock-t-kai", role: "assistant", invited: false }]);
  });
});

describe("demo team history", () => {
  beforeEach(resetMockTrainers);
  const history = async (id = "mock-t-kai") => (await mockAdminApi.teamHistory(id)).map((e) => [e.action, e.memberName, e.from, e.to]);

  test("starts with Kai's Studio's seed, newest first", async () => {
    expect(await history()).toEqual([
      ["member_only_set", "Lee Ong", null, null],
      ["member_added", "Lee Ong", null, "coach"],
      ["member_added", "Mia Wong", null, "coach"],
      ["team_created", null, null, "Kai's Studio"],
    ]);
  });

  test("each change writes exactly one event, by the demo's admin; a refused or no-op change writes none", async () => {
    const before = (await mockAdminApi.teamHistory("mock-t-kai")).length;
    await mockAdminApi.setMemberRole("mock-t-kai", "mock-t-mia", "assistant");
    await mockAdminApi.setMemberRole("mock-t-kai", "mock-t-mia", "assistant"); // no change
    await mockAdminApi.setTeam("mock-t-kai", "Kai's Studio"); // same name
    await expect(mockAdminApi.setMemberRole("mock-t-kai", "mock-t-mia", "owner" as never)).rejects.toThrow();
    await expect(mockAdminApi.addMember("mock-t-kai", { trainerId: "mock-t-mia", role: "coach", memberOnly: false })).rejects.toThrow();
    await mockAdminApi.setTeam("mock-t-kai", "Kai Tan Studio");
    await mockAdminApi.removeMember("mock-t-kai", "mock-t-mia");
    const after = await mockAdminApi.teamHistory("mock-t-kai");
    expect(after.length).toBe(before + 3);
    expect(after.slice(0, 3).map((e) => [e.action, e.memberName, e.from, e.to, e.actorName])).toEqual([
      ["member_removed", "Mia Wong", "assistant", null, "You (demo)"],
      ["team_renamed", null, "Kai's Studio", "Kai Tan Studio", "You (demo)"],
      ["role_changed", "Mia Wong", "coach", "assistant", "You (demo)"],
    ]);
  });

  test("a new team-only person records both changes; deleting an unused invite keeps their name", async () => {
    const rows = await mockAdminApi.addMember("mock-t-kai", { name: "Ann Lim", email: "ann@demo.test", role: "assistant", memberOnly: true });
    const ann = rows.find((r) => r.email === "ann@demo.test")!;
    expect((await history()).slice(0, 2)).toEqual([
      ["member_only_set", "Ann Lim", null, null],
      ["member_added", "Ann Lim", null, "assistant"],
    ]);
    await mockAdminApi.removeTrainer(ann.id);
    expect((await history())[0]).toEqual(["member_removed", "Ann Lim", "assistant", null]);
    expect((await mockAdminApi.trainers()).some((r) => r.id === ann.id)).toBe(false);
  });

  test("making a team writes team_created; team-only is recorded in each team the person is in", async () => {
    await mockAdminApi.setTeam("mock-t-mo", "Mo's Gym");
    expect(await history("mock-t-mo")).toEqual([["team_created", null, null, "Mo's Gym"]]);
    await mockAdminApi.updateTrainer("mock-t-lee", { memberOnly: false });
    expect((await history())[0]).toEqual(["member_only_cleared", "Lee Ong", null, null]);
  });

  test("turning a team owner's access off and on pauses and resumes the team", async () => {
    await mockAdminApi.updateTrainer("mock-t-kai", { disabled: true });
    await mockAdminApi.updateTrainer("mock-t-kai", { disabled: true }); // already off
    await mockAdminApi.updateTrainer("mock-t-mia", { disabled: true }); // a member, not the owner
    await mockAdminApi.updateTrainer("mock-t-kai", { disabled: false });
    expect((await history()).slice(0, 2)).toEqual([
      ["team_resumed", null, null, "Kai's Studio"],
      ["team_paused", null, null, "Kai's Studio"],
    ]);
    expect((await history())[2][0]).toBe("member_only_set");
  });

  test("an unused invite that owns a team isn't deleted", async () => {
    await mockAdminApi.setTeam("mock-t-mo", "Mo's Gym");
    await expect(mockAdminApi.removeTrainer("mock-t-mo")).rejects.toThrow("dissolve the team first");
    await mockAdminApi.addMember("mock-t-mo", { trainerId: "mock-t-mia", role: "coach", memberOnly: false });
    await expect(mockAdminApi.removeTrainer("mock-t-mo")).rejects.toThrow("remove the team's members or invites first");
    expect((await mockAdminApi.trainers()).some((r) => r.id === "mock-t-mo")).toBe(true);
  });
});
