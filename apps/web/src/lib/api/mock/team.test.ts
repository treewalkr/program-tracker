import { beforeEach, describe, expect, test } from "bun:test";
import { TEAM_LIMIT_ERRORS, TEAM_MAX_WAITING_INVITES } from "@pt/shared";
import { mockTeamApi, resetMockTeam } from "./team";

/** The demo's own team mirrors the API's /v1/team: same refusals, same history lines, no directory leak. */
describe("the demo's own team", () => {
  beforeEach(() => resetMockTeam());

  test("one read: the team, its people (an invite too) and its history, newest first", async () => {
    const view = await mockTeamApi.team();
    expect(view.team).toEqual({ id: "mock-ws-own", name: "Your Studio" });
    expect(view.members.map((m) => [m.email, m.status])).toEqual([
      ["mia@demo.test", "active"],
      ["lee@demo.test", "active"],
      ["sam@demo.test", "invited"],
    ]);
    expect(view.events[0].action).toBe("member_invited");
  });

  test("an invite shows only the email typed, and says so in the history", async () => {
    const view = await mockTeamApi.inviteToTeam(" Ana@Demo.test ", "assistant");
    expect(view.members.at(-1)).toMatchObject({ name: null, email: "ana@demo.test", role: "assistant", status: "invited", memberOnly: false });
    expect(view.events[0]).toMatchObject({ action: "member_invited", memberName: null, memberEmail: "ana@demo.test", to: "assistant" });
  });

  test("the API's refusals: your own email, someone already in, someone already invited, not an email", async () => {
    await expect(mockTeamApi.inviteToTeam("you@demo.test", "coach")).rejects.toThrow("your own email");
    await expect(mockTeamApi.inviteToTeam("mia@demo.test", "coach")).rejects.toThrow("already in your team");
    await expect(mockTeamApi.inviteToTeam("sam@demo.test", "coach")).rejects.toThrow("already invited");
    await expect(mockTeamApi.inviteToTeam("nope", "coach")).rejects.toThrow();
    await expect(mockTeamApi.setTeamRole("mock-tm-nobody", "coach")).rejects.toThrow("member not found");
  });

  test("rename, a role, remove and taking an invite back each write one line", async () => {
    const before = (await mockTeamApi.team()).events.length;
    await mockTeamApi.renameTeam("Your Gym");
    await mockTeamApi.renameTeam("Your Gym");
    await mockTeamApi.setTeamRole("mock-tm-mia", "assistant");
    await mockTeamApi.removeFromTeam("mock-tm-lee");
    const view = await mockTeamApi.removeFromTeam("mock-tm-sam");
    expect(view.team.name).toBe("Your Gym");
    expect(view.members.map((m) => [m.email, m.role])).toEqual([["mia@demo.test", "assistant"]]);
    expect(view.events.slice(0, 4).map((e) => e.action)).toEqual(["invite_cancelled", "member_removed", "role_changed", "team_renamed"]);
    expect(view.events).toHaveLength(before + 4);
    expect(view.events[0].memberName).toBeNull();
  });

  test("the API's limit: invites waiting stop at the cap, whatever the email", async () => {
    // the seed has one waiting (sam@demo.test)
    for (let i = 1; i < TEAM_MAX_WAITING_INVITES; i++) await mockTeamApi.inviteToTeam(`p${i}@demo.test`, "coach");
    await expect(mockTeamApi.inviteToTeam("one-more@demo.test", "coach")).rejects.toThrow(TEAM_LIMIT_ERRORS.invites);
  }, 10_000);
});
