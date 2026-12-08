import {
  FEATURE_VALUES,
  TRAINER_FEATURES,
  featureGlobals,
  isFeatureValue,
  resolveFeature,
  type MemberRole,
  type PlatformRole,
  type TrainerFeature,
} from "@pt/shared";
import type { AddMember, TrainerAccount, TrainerFeatures } from "../admin";

/**
 * The demo's trainer accounts (Platform → Trainers), in memory for the tab: the
 * same calls as `adminApi`'s trainer ones, with the API's refusals, so the
 * console — roles and teams included — can be tried without a server. "You"
 * are the env admin row (always admin, access always on). Kai owns "Kai's
 * Studio": Mia coaches in it, Lee works only in it.
 */
const day = 86_400_000;
const at = (daysAgo: number) => new Date(Date.now() - daysAgo * day).toISOString();

const seed = (): TrainerAccount[] => ([
  { id: "mock-t-you", name: "You (demo)", email: "you@demo.test", avatarUrl: null, access: "active", isAdmin: true, platformRole: "admin", clientCount: 3, createdAt: at(400), lastSignInAt: at(0), disabledAt: null },
  { id: "mock-t-sue", name: "Sue Park", email: "sue@demo.test", avatarUrl: null, access: "active", isAdmin: false, platformRole: "support", clientCount: 0, createdAt: at(90), lastSignInAt: at(2), disabledAt: null },
  { id: "mock-t-kai", name: "Kai Tan", email: "kai@demo.test", avatarUrl: null, access: "active", isAdmin: false, platformRole: null, clientCount: 12, createdAt: at(200), lastSignInAt: at(1), disabledAt: null },
  { id: "mock-t-mo", name: "Mo Reyes", email: "mo@demo.test", avatarUrl: null, access: "invited", isAdmin: false, platformRole: null, clientCount: 0, createdAt: at(5), lastSignInAt: null, disabledAt: null },
  { id: "mock-t-mia", name: "Mia Wong", email: "mia@demo.test", avatarUrl: null, access: "active", isAdmin: false, platformRole: null, clientCount: 4, createdAt: at(60), lastSignInAt: at(1), disabledAt: null },
  { id: "mock-t-lee", name: "Lee Ong", email: "lee@demo.test", avatarUrl: null, access: "active", isAdmin: false, platformRole: null, clientCount: 0, createdAt: at(20), lastSignInAt: at(3), disabledAt: null },
] satisfies TrainerAccount[]).map((r) => ({ ...r, teamName: r.id === "mock-t-kai" ? "Kai's Studio" : null, memberOnly: r.id === "mock-t-lee", teams: [] as { workspaceId: string; role: string }[] }));

/** The demo's memberships, oldest first: `[team, member, role]`. */
const seedMembers = (): [string, string, MemberRole][] => [
  ["mock-t-kai", "mock-t-mia", "coach"],
  ["mock-t-kai", "mock-t-lee", "coach"],
];
let members = seedMembers();

let rows = seed();

/** Each demo trainer's feature overrides, kept with the row. Kai starts with paste import off, so the panel has something to show. */
const seedOverrides = (): Record<string, Partial<Record<TrainerFeature, string>>> => ({ "mock-t-kai": { imports: "off" } });
let overrides = seedOverrides();
/** The demo's global values: plan chat off, as on a fresh server; the others on. */
const GLOBALS = featureGlobals("off");

/** Tests: back to the seed list. */
export const resetMockTrainers = () => {
  rows = seed();
  overrides = seedOverrides();
  members = seedMembers();
};

/** Every row with its memberships, as the API's list answers. */
const list = (): TrainerAccount[] =>
  rows.map((r) => ({
    ...r,
    featureOverrides: { ...overrides[r.id] },
    teams: members.filter(([, m]) => m === r.id).map(([w, , role]) => ({ workspaceId: w, role })),
  }));
const withTeams = (r: TrainerAccount): TrainerAccount => list().find((x) => x.id === r.id) ?? r;

function featuresOf(id: string): TrainerFeatures {
  const row = find(id);
  const own = overrides[id] ?? {};
  return {
    trainer: { id: row.id, name: row.name },
    features: TRAINER_FEATURES.map((f) => ({
      feature: f,
      value: resolveFeature(f, { killed: false, override: own[f], global: GLOBALS[f] }),
      override: own[f] ?? null,
      global: GLOBALS[f],
      killed: false,
      values: [...FEATURE_VALUES[f]],
      updatedAt: own[f] ? new Date().toISOString() : null,
    })),
  };
}

/** The API's refusal for a platform account as a member (routes/admin.ts). */
const PLATFORM_MEMBER = "a platform admin or support account can't join a team — use View as to look inside an account";

/** The API's refusals for team-only (lib/admin memberOnlyProblem). */
function memberOnlyProblem(person: TrainerAccount, inTeam: boolean): string | null {
  if (person.isAdmin || person.platformRole) return "a platform admin or support account can't be team-only";
  if (person.teamName) return "a team owner can't be team-only";
  if (!inTeam) return "add them to a team first";
  if (person.clientCount > 0) return "they have clients of their own — their data would become unreachable";
  return null;
}

const find = (id: string) => {
  const row = rows.find((r) => r.id === id);
  if (!row) throw new Error("trainer not found");
  return row;
};
const put = (next: TrainerAccount) => {
  rows = rows.map((r) => (r.id === next.id ? next : r));
  return { ...next };
};

export const mockAdminApi = {
  async trainers(): Promise<TrainerAccount[]> {
    return list();
  },
  async trainerFeatures(id: string): Promise<TrainerFeatures> {
    return featuresOf(id);
  },
  async setTrainerFeature(id: string, feature: TrainerFeature, value: string | null): Promise<TrainerFeatures> {
    find(id);
    if (value !== null && !isFeatureValue(feature, value)) throw new Error(`${feature} takes ${FEATURE_VALUES[feature].join(", ")} (or null to inherit)`);
    const { [feature]: _, ...rest } = overrides[id] ?? {};
    overrides = { ...overrides, [id]: value === null ? rest : { ...rest, [feature]: value } };
    return featuresOf(id);
  },
  async addTrainer(body: { name: string; email: string }): Promise<TrainerAccount> {
    const email = body.email.trim().toLowerCase();
    if (rows.some((r) => r.email === email)) throw new Error(`${email} already has an account`);
    const row: TrainerAccount = {
      id: `mock-t-${crypto.randomUUID()}`,
      name: body.name.trim(),
      email,
      avatarUrl: null,
      access: "invited",
      isAdmin: false,
      platformRole: null,
      clientCount: 0,
      createdAt: new Date().toISOString(),
      lastSignInAt: null,
      disabledAt: null,
      teamName: null,
      memberOnly: false,
      teams: [],
    };
    rows = [...rows, row];
    return { ...row };
  },
  async updateTrainer(id: string, body: { name?: string; disabled?: boolean; memberOnly?: boolean }): Promise<TrainerAccount> {
    const row = find(id);
    if (body.disabled && row.isAdmin) throw new Error("the admin account can't be disabled");
    if (body.memberOnly && !row.memberOnly) {
      const problem = memberOnlyProblem(row, members.some(([, m]) => m === id));
      if (problem) throw new Error(problem);
    }
    const disabledAt = body.disabled === undefined ? row.disabledAt : body.disabled ? (row.disabledAt ?? new Date().toISOString()) : null;
    return withTeams(
      put({
        ...row,
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.memberOnly !== undefined ? { memberOnly: body.memberOnly } : {}),
        disabledAt,
        access: disabledAt ? "disabled" : row.lastSignInAt ? "active" : "invited",
      }),
    );
  },
  async setTeam(id: string, name: string | null): Promise<TrainerAccount[]> {
    const row = find(id);
    if (row.memberOnly) throw new Error("a team-only person can't own a team");
    const next = name?.trim() || null;
    if (!next && members.some(([w]) => w === id)) throw new Error("remove the team's members first");
    put({ ...row, teamName: next });
    return list();
  },
  async addMember(teamId: string, body: AddMember): Promise<TrainerAccount[]> {
    if (body.role !== "coach") throw new Error("only coaches for now: assistants come with role limits");
    const team = find(teamId);
    if (!team.teamName) throw new Error("make this account a team first");
    let memberId: string;
    if ("trainerId" in body) {
      const person = find(body.trainerId);
      if (person.id === team.id) throw new Error("the owner is already in their own team");
      if (person.id === "mock-t-you") throw new Error("you can't add yourself to a team");
      if (person.isAdmin || person.platformRole) throw new Error(PLATFORM_MEMBER);
      if (members.some(([w, m]) => w === teamId && m === person.id)) throw new Error(`${person.name} is already in this team`);
      if (body.memberOnly && !person.memberOnly) {
        const problem = memberOnlyProblem(person, true);
        if (problem) throw new Error(problem);
        put({ ...person, memberOnly: true });
      }
      memberId = person.id;
    } else {
      const added = await mockAdminApi.addTrainer({ name: body.name, email: body.email });
      if (body.memberOnly) put({ ...find(added.id), memberOnly: true });
      memberId = added.id;
    }
    members = [...members, [teamId, memberId, body.role]];
    return list();
  },
  async setMemberRole(teamId: string, memberId: string, role: MemberRole): Promise<TrainerAccount[]> {
    if (role !== "coach") throw new Error("only coaches for now: assistants come with role limits");
    if (!members.some(([w, m]) => w === teamId && m === memberId)) throw new Error("member not found");
    members = members.map(([w, m, r]) => (w === teamId && m === memberId ? [w, m, role] : [w, m, r]));
    return list();
  },
  async removeMember(teamId: string, memberId: string): Promise<{ trainers: TrainerAccount[]; lockedOut: boolean }> {
    if (!members.some(([w, m]) => w === teamId && m === memberId)) throw new Error("member not found");
    members = members.filter(([w, m]) => !(w === teamId && m === memberId));
    const person = find(memberId);
    return { trainers: list(), lockedOut: !!person.memberOnly && !members.some(([, m]) => m === memberId) };
  },
  async removeTrainer(id: string): Promise<void> {
    const row = find(id);
    if (row.access !== "invited" || row.isAdmin) throw new Error("this trainer has signed in — disable them instead");
    rows = rows.filter((r) => r.id !== id);
  },
  async setRole(id: string, role: PlatformRole | null): Promise<TrainerAccount> {
    const row = find(id);
    if (row.isAdmin) throw new Error("the admin account's role can't be changed");
    if (role && row.memberOnly) throw new Error("a team-only person can't hold a platform role");
    if (role && members.some(([, m]) => m === id)) throw new Error("they're in a team — remove them from the team first");
    return withTeams(put({ ...row, platformRole: role }));
  },
};
