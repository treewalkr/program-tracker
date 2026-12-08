import { describe, expect, test } from "bun:test";
import type { TeamEvent } from "$lib/api/admin";
import { teamEventText } from "./teamHistory";

const ev = (over: Partial<TeamEvent>): TeamEvent => ({
  id: "e1",
  action: "member_added",
  memberId: "m1",
  memberEmail: "mia@x.test",
  memberName: "Mia Wong",
  from: null,
  to: null,
  actorName: "Kai",
  at: "2026-12-01T00:00:00.000Z",
  ...over,
});

describe("a team history line", () => {
  test("says each change in words", () => {
    expect(teamEventText(ev({ action: "team_created", memberName: null, to: "Kai's Studio" }))).toBe("Made the team Kai's Studio");
    expect(teamEventText(ev({ action: "team_renamed", from: "A", to: "B" }))).toBe("Renamed the team from A to B");
    expect(teamEventText(ev({ action: "team_closed", from: "A" }))).toBe("Dissolved A");
    expect(teamEventText(ev({ action: "team_paused", memberName: null, to: "A" }))).toBe("Turned the owner's access off: the team is paused");
    expect(teamEventText(ev({ action: "team_resumed", memberName: null, to: "A" }))).toBe("Turned the owner's access back on: the team works again");
    expect(teamEventText(ev({ action: "member_added", to: "assistant" }))).toBe("Added Mia Wong as assistant");
    expect(teamEventText(ev({ action: "member_removed", from: "coach" }))).toBe("Removed Mia Wong (coach)");
    expect(teamEventText(ev({ action: "role_changed", from: "coach", to: "assistant" }))).toBe("Changed Mia Wong from coach to assistant");
    expect(teamEventText(ev({ action: "member_only_set" }))).toBe("Made Mia Wong team-only");
    expect(teamEventText(ev({ action: "member_only_cleared" }))).toBe("Gave Mia Wong an account of their own");
  });

  test("says the owner's invites and a member leaving (4c)", () => {
    // an invite carries only the email the owner typed: nothing more until the person accepts
    expect(teamEventText(ev({ action: "member_invited", memberName: null, to: "coach" }))).toBe("Invited mia@x.test as coach");
    expect(teamEventText(ev({ action: "invite_accepted", to: "assistant" }))).toBe("Mia Wong joined as assistant");
    expect(teamEventText(ev({ action: "invite_declined", memberName: null }))).toBe("mia@x.test declined the invite");
    expect(teamEventText(ev({ action: "invite_cancelled", memberName: null, from: "coach" }))).toBe("Cancelled the invite to mia@x.test");
    expect(teamEventText(ev({ action: "member_left", from: "coach" }))).toBe("Mia Wong left the team (coach)");
  });

  test("a member with no stored name reads by email", () => {
    expect(teamEventText(ev({ memberName: null, to: "coach" }))).toBe("Added mia@x.test as coach");
  });
});
