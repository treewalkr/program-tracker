import { describe, expect, test } from "bun:test";
import type { TrainerAccount } from "$lib/api/admin";
import { leftoverInvite, strandedOf, teamSizesOf } from "./adminTeamRows";

const row = (extra: Partial<TrainerAccount>): TrainerAccount =>
  ({ id: "t", name: "Ana", email: "ana@x.test", access: "active", memberOnly: false, teams: [], clientCount: 0, ...extra }) as TrainerAccount;

describe("Platform → Trainers team rows", () => {
  test("a cancelled invite's row is a leftover invite, not a stranded member", () => {
    const left = row({ memberOnly: true, access: "invited" });
    expect(leftoverInvite(left)).toBe(true);
    expect(strandedOf(left)).toBe(false);
  });

  test("a team-only person who signed in and has no team is stranded", () => {
    const stranded = row({ memberOnly: true, access: "active" });
    expect(strandedOf(stranded)).toBe(true);
    expect(leftoverInvite(stranded)).toBe(false);
  });

  test("a waiting invite keeps a row from being leftover, and isn't counted as a member", () => {
    const waiting = row({ id: "w", memberOnly: true, access: "invited", teams: [{ workspaceId: "kai", role: "coach", invited: true }] });
    const mia = row({ id: "m", teams: [{ workspaceId: "kai", role: "coach", invited: false }] });
    expect(leftoverInvite(waiting)).toBe(false);
    expect(teamSizesOf([waiting, mia]).get("kai")).toBe(1);
  });
});
