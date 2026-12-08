import { MEMBER_ROLES, TEAM_LIMIT_ERRORS, TEAM_MAX_PEOPLE, TEAM_MAX_WAITING_INVITES, type MemberRole, type TeamEventAction } from "@pt/shared";
import type { TeamEvent } from "../admin";
import type { TeamMemberDto, TeamViewDto } from "../types";
import { mockLeaveTeam } from "./scenario";

/**
 * The demo's own team (Settings → Team with `?team=owner`), in memory until a reload: the same calls
 * as the API's `/v1/team`, with its refusals. "Your Studio" has Mia (coach), Lee (an assistant who
 * works only in teams) and an invite to sam@demo.test still waiting. As on the API, a waiting
 * invite shows only the email typed — whether it had an account never shows — and every change
 * writes one history line.
 */
const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
const YOU = { name: "You (demo)", email: "you@demo.test" };
const TEAM = { id: "mock-ws-own", name: "Your Studio" };

const seedMembers = (): TeamMemberDto[] => [
  { id: "mock-tm-mia", name: "Mia Wong", email: "mia@demo.test", role: "coach", status: "active", memberOnly: false, since: ago(40) },
  { id: "mock-tm-lee", name: "Lee Ong", email: "lee@demo.test", role: "assistant", status: "active", memberOnly: true, since: ago(20) },
  { id: "mock-tm-sam", name: null, email: "sam@demo.test", role: "coach", status: "invited", memberOnly: false, since: ago(2) },
];

const line = (
  action: TeamEventAction,
  daysAgo: number,
  member: { id: string; email: string; name: string | null } | null,
  from: string | null = null,
  to: string | null = null,
  actorName: string | null = YOU.name,
): TeamEvent => ({
  id: `mock-tev-${crypto.randomUUID()}`,
  action,
  memberId: member?.id ?? null,
  memberEmail: member?.email ?? null,
  memberName: member?.name ?? null,
  from,
  to,
  actorName,
  at: ago(daysAgo),
});

/** Newest first, as the API answers. */
const seedEvents = (): TeamEvent[] => [
  line("member_invited", 2, { id: "mock-tm-sam", email: "sam@demo.test", name: null }, null, "coach"),
  line("role_changed", 12, { id: "mock-tm-lee", email: "lee@demo.test", name: "Lee Ong" }, "coach", "assistant"),
  line("member_only_set", 19.9, { id: "mock-tm-lee", email: "lee@demo.test", name: "Lee Ong" }, null, null, "Platform admin"),
  line("member_added", 20, { id: "mock-tm-lee", email: "lee@demo.test", name: "Lee Ong" }, null, "coach", "Platform admin"),
  line("member_added", 40, { id: "mock-tm-mia", email: "mia@demo.test", name: "Mia Wong" }, null, "coach", "Platform admin"),
  line("team_created", 41, null, null, TEAM.name, "Platform admin"),
];

let name = TEAM.name;
let members = seedMembers();
let events = seedEvents();
let lastAt = 0;

/** Tests: back to the seed team. */
export function resetMockTeam(): void {
  name = TEAM.name;
  members = seedMembers();
  events = seedEvents();
}

const record = (e: TeamEvent) => {
  lastAt = Math.max(Date.now(), lastAt + 1);
  events = [{ ...e, at: new Date(lastAt).toISOString() }, ...events];
};
const view = (): TeamViewDto => ({ team: { ...TEAM, name }, members: members.map((m) => ({ ...m })), events: events.slice(0, 200) });
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const asLine = (m: TeamMemberDto) => ({ id: m.id, email: m.email, name: m.status === "invited" && m.name === null ? null : m.name });
const find = (id: string) => {
  const m = members.find((x) => x.id === id);
  if (!m) throw new Error("member not found");
  return m;
};

export const mockTeamApi = {
  async team(): Promise<TeamViewDto> {
    await delay(150);
    return view();
  },
  async renameTeam(next: string): Promise<TeamViewDto> {
    await delay(150);
    const trimmed = next.trim();
    if (!trimmed) throw new Error("name the team");
    if (trimmed !== name) record(line("team_renamed", 0, null, name, trimmed));
    name = trimmed;
    return view();
  },
  async inviteToTeam(raw: string, role: MemberRole): Promise<TeamViewDto> {
    await delay(200);
    const email = raw.trim().toLowerCase();
    if (!EMAIL.test(email)) throw new Error("that isn't an email address");
    if (!MEMBER_ROLES.includes(role)) throw new Error("a member is a coach or an assistant");
    if (email === YOU.email) throw new Error("that's your own email: you own this team");
    const already = members.find((m) => m.email === email);
    if (already) throw new Error(already.status === "invited" && already.name === null ? `${email} is already invited` : `${email} is already in your team`);
    if (members.length >= TEAM_MAX_PEOPLE) throw new Error(TEAM_LIMIT_ERRORS.full);
    if (members.filter((m) => m.name === null).length >= TEAM_MAX_WAITING_INVITES) throw new Error(TEAM_LIMIT_ERRORS.invites);
    const made: TeamMemberDto = { id: `mock-tm-${crypto.randomUUID()}`, name: null, email, role, status: "invited", memberOnly: false, since: new Date().toISOString() };
    members = [...members, made];
    record(line("member_invited", 0, asLine(made), null, role));
    return view();
  },
  async setTeamRole(memberId: string, role: MemberRole): Promise<TeamViewDto> {
    await delay(150);
    if (!MEMBER_ROLES.includes(role)) throw new Error("a member is a coach or an assistant");
    const m = find(memberId);
    if (m.role !== role) record(line("role_changed", 0, asLine(m), m.role, role));
    members = members.map((x) => (x.id === memberId ? { ...x, role } : x));
    return view();
  },
  async removeFromTeam(memberId: string): Promise<TeamViewDto> {
    await delay(150);
    const m = find(memberId);
    const waiting = m.status === "invited" && m.name === null;
    record(line(waiting ? "invite_cancelled" : "member_removed", 0, asLine(m), m.role));
    members = members.filter((x) => x.id !== memberId);
    return view();
  },
  /** The demo leaves the team it works in (`?team=coach|assistant|member-only`); kept for the tab. */
  async leaveTeam(): Promise<{ lockedOut: boolean }> {
    await delay(150);
    return mockLeaveTeam();
  },
};
