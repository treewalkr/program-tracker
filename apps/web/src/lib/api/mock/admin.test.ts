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
    expect((await row("mock-t-mia")).teams).toEqual([{ workspaceId: "mock-t-kai", role: "coach" }]);
    expect(await row("mock-t-lee")).toMatchObject({ memberOnly: true, teams: [{ workspaceId: "mock-t-kai", role: "coach" }] });
  });

  test("make a team, add an existing trainer and someone new team-only, then remove and dissolve", async () => {
    await mockAdminApi.setTeam("mock-t-mo", "Mo's Gym");
    let rows = await mockAdminApi.addMember("mock-t-mo", { trainerId: "mock-t-mia", role: "coach", memberOnly: false });
    expect(rows.find((r) => r.id === "mock-t-mia")?.teams).toHaveLength(2);
    rows = await mockAdminApi.addMember("mock-t-mo", { name: "Ann Lim", email: "ann@demo.test", role: "coach", memberOnly: true });
    const ann = rows.find((r) => r.email === "ann@demo.test")!;
    expect(ann).toMatchObject({ memberOnly: true, access: "invited", teams: [{ workspaceId: "mock-t-mo", role: "coach" }] });
    expect(mockAdminApi.setTeam("mock-t-mo", null)).rejects.toThrow("remove the team's members first");
    expect((await mockAdminApi.removeMember("mock-t-mo", "mock-t-mia")).lockedOut).toBe(false);
    // team-only and in no team now: locked out until added again or made a regular trainer
    expect((await mockAdminApi.removeMember("mock-t-mo", ann.id)).lockedOut).toBe(true);
    expect((await mockAdminApi.updateTrainer(ann.id, { memberOnly: false })).memberOnly).toBe(false);
    rows = await mockAdminApi.setTeam("mock-t-mo", null);
    expect(rows.find((r) => r.id === "mock-t-mo")?.teamName).toBeNull();
  });

  test("the API's refusals: assistants wait for role limits, team-only needs a team and no clients of their own", async () => {
    expect(mockAdminApi.addMember("mock-t-kai", { trainerId: "mock-t-mo", role: "assistant", memberOnly: false })).rejects.toThrow("only coaches");
    expect(mockAdminApi.setMemberRole("mock-t-kai", "mock-t-mia", "assistant")).rejects.toThrow("only coaches");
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
});
