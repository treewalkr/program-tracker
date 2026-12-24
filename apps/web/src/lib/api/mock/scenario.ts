import { capabilitiesOf, isPlatformRole, teamCapabilitiesOf, type TeamCapability, type TeamRole } from "@pt/shared";
import type { PlanChatMode, SessionAccess, SessionFeatures, SessionFlags, SessionInvite, SessionTeams, SessionWorkspace } from "../auth";

/**
 * The raw `?mock=` demo choice, kept for the tab in sessionStorage (its own key, apart from the
 * portal mock's), so a name set on one URL still holds after navigating. The trainer mock reads
 * it once, when it loads: `roster` swaps the three demo members for the 25-member roster
 * (bigRoster.ts); `ended` moves Maya's block back so it ended three days ago (and gives her a cardio target). `?mock=off` clears it.
 */
const KEY = "pt.mock.trainer";

export function mockScenarioName(): string | null {
  if (typeof location === "undefined") return null;
  const asked = new URLSearchParams(location.search).get("mock");
  try {
    if (asked) sessionStorage.setItem(KEY, asked === "off" ? "" : asked);
    return sessionStorage.getItem(KEY) || null;
  } catch {
    return asked && asked !== "off" ? asked : null;
  }
}

const FLAGS_KEY = "pt.mock.flags";

/**
 * Feature flags for the demo, kept for the tab like the scenario: `?flags=plan_chat` switches the
 * plan chat on beside the old builder (both), `?flags=plan_chat_only` makes it replace the old
 * builder screens (a comma list, for more later), `?flags=off` clears them. Off by default, as on a
 * fresh server. Reads the load's URL, not `location`, so a client-side navigation counts.
 */
export function mockFlags(params: URLSearchParams): SessionFlags & { planChatMode: PlanChatMode } {
  const asked = params.get("flags");
  let on = asked && asked !== "off" ? asked : "";
  try {
    if (asked) sessionStorage.setItem(FLAGS_KEY, on);
    on = sessionStorage.getItem(FLAGS_KEY) ?? "";
  } catch {
    // no storage: the URL alone decides
  }
  const names = on.split(",").map((s) => s.trim());
  const planChatMode: PlanChatMode = names.includes("plan_chat_only") ? "only" : names.includes("plan_chat") ? "both" : "off";
  // `?flags=teams` turns teams on alone (the admin's team tools); `?team=` turns them on too
  return { impersonation: false, planChat: planChatMode !== "off", planChatMode, ...(names.includes("teams") ? { teams: true } : {}) };
}

const FEATURES_KEY = "pt.mock.features";

/** `?features=` names: the API's feature names, as the admin's Features panel shows them. */
const FEATURE_KEYS: Record<string, keyof SessionFeatures> = {
  ai_drafts: "aiDrafts",
  imports: "imports",
  client_portal: "clientPortal",
};

/**
 * This account's features in the demo, kept for the tab like the flags: every one on, as on a
 * fresh server; `?features=-imports,-ai_drafts,-client_portal` turns those off (a plain name turns
 * one back on), `?features=off` clears the choice. Plan chat stays on `?flags=`. Unknown names are
 * ignored.
 */
export function mockFeatures(params: URLSearchParams): SessionFeatures {
  const asked = params.get("features");
  let list = asked && asked !== "off" ? asked : "";
  try {
    if (asked) sessionStorage.setItem(FEATURES_KEY, list);
    list = sessionStorage.getItem(FEATURES_KEY) ?? "";
  } catch {
    // no storage: the URL alone decides
  }
  const out: SessionFeatures = { aiDrafts: true, imports: true, clientPortal: true };
  for (const raw of list.split(",")) {
    const name = raw.trim();
    const off = name.startsWith("-");
    const key = FEATURE_KEYS[off ? name.slice(1) : name];
    if (key) out[key] = !off;
  }
  return out;
}

/** Whether a feature is on in the demo, where the mock API must act on it itself (no location, as in tests: on). */
export const mockFeatureOn = (f: keyof SessionFeatures): boolean =>
  typeof location === "undefined" || mockFeatures(new URLSearchParams(location.search))[f];

const ROLE_KEY = "pt.mock.role";

/**
 * The demo's platform role, kept for the tab like the flags: `?role=support`
 * shows the app as support (Platform → Trainers read-only, feedback answering,
 * no workspace settings), `?role=trainer` as an ordinary trainer, `?role=admin`
 * or `?role=off` back to the default — the demo is the admin, as AUTH_DISABLED is.
 */
export function mockAccess(params: URLSearchParams): SessionAccess {
  const asked = params.get("role");
  let role = asked && asked !== "off" ? asked : "";
  try {
    if (asked) sessionStorage.setItem(ROLE_KEY, role);
    role = sessionStorage.getItem(ROLE_KEY) ?? "";
  } catch {
    // no storage: the URL alone decides
  }
  if (role === "trainer") return { platformRole: null, capabilities: [] };
  return isPlatformRole(role) ? { platformRole: role, capabilities: capabilitiesOf(role) } : {};
}

const TEAM_KEY = "pt.mock.team";
const PLACE_KEY = "pt.mock.workspace";
/** Teams the demo left (comma ids), and an invite it answered: kept for the tab, cleared by a new `?team=`. */
const LEFT_KEY = "pt.mock.left";
const ANSWERED_KEY = "pt.mock.invite";
export const MOCK_TEAMS = ["owner", "coach", "assistant", "member-only", "ended", "invited"] as const;
export type MockTeam = (typeof MOCK_TEAMS)[number];

/** The demo's places to work: your own account, Kai's Studio (Kai's account, a team) and Mia's Gym. */
const OWN: SessionWorkspace = { id: "mock-ws-own", name: "You (demo)", own: true, role: "owner" };
const team = (id: string, name: string, role: TeamRole): SessionWorkspace => ({ id, name, own: false, role });

/** Each demo's places, the one it lands in first. Every demo has two, so the switcher shows. */
function placesOf(demo: MockTeam): { all: SessionWorkspace[]; landing: string } {
  switch (demo) {
    // your account is a team (you own it); you also coach in Mia's Gym
    case "owner":
      return { all: [{ ...OWN, name: "Your Studio" }, team("mock-ws-mia", "Mia's Gym", "coach")], landing: OWN.id };
    case "coach":
    case "assistant":
      return { all: [OWN, team("mock-ws-kai", "Kai's Studio", demo)], landing: "mock-ws-kai" };
    // no account of your own: two teams, never "Your account"
    case "member-only":
      return { all: [team("mock-ws-kai", "Kai's Studio", "coach"), team("mock-ws-mia", "Mia's Gym", "coach")], landing: "mock-ws-kai" };
    // removed from Kai's Studio: back in your own account, the only place left
    case "ended":
    // a solo trainer Kai has invited to Kai's Studio (the invite to join or decline)
    case "invited":
      return { all: [OWN], landing: OWN.id };
  }
}

/** The invite `?team=invited` shows until it is answered. */
const KAI_INVITE: SessionInvite = { workspaceId: "mock-ws-kai", name: "Kai's Studio", role: "coach", at: "2026-12-06T09:00:00.000Z" };

const read = (key: string): string | null => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};
const store = (key: string, value: string | null): void => {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // no storage: the change lasts until the reload
  }
};
const leftIds = () => (read(LEFT_KEY) ?? "").split(",").filter(Boolean);

/**
 * The demo's team, kept for the tab like the role: `?team=owner|coach|assistant|member-only` fills
 * the session's workspace and workspaces (two places, so the switcher shows) and turns teams on;
 * `?team=ended` is a coach just removed from Kai's Studio (the one-line note, until it's cleared);
 * `?team=off` clears it. Composes with `?role=` (the platform role) and `?flags=`. Where the demo
 * works now is kept apart (`mockSwitchWorkspace`), so a switch survives the reload.
 */
export function mockTeam(params: URLSearchParams, { write = true }: { write?: boolean } = {}): SessionTeams | null {
  const asked = params.get("team");
  let demo = asked && asked !== "off" ? asked : "";
  let stored: string | null = null;
  try {
    if (asked && write) {
      sessionStorage.setItem(TEAM_KEY, demo);
      for (const key of [PLACE_KEY, LEFT_KEY, ANSWERED_KEY]) sessionStorage.removeItem(key);
    }
    if (!asked) demo = sessionStorage.getItem(TEAM_KEY) ?? "";
    // a fresh ?team= starts where that demo lands, whatever an earlier one stored
    stored = asked && !write ? null : sessionStorage.getItem(PLACE_KEY);
  } catch {
    // no storage: the URL alone decides, the demo where it lands
  }
  if (!(MOCK_TEAMS as readonly string[]).includes(demo)) return null;
  const places = placesOf(demo as MockTeam);
  // a fresh ?team= has left nothing yet
  const left = asked && !write ? [] : leftIds();
  const all = places.all.filter((w) => !left.includes(w.id));
  const memberOnly = demo === "member-only";
  const invites = demo === "invited" && !(asked && !write) && read(ANSWERED_KEY) ? [] : demo === "invited" ? [KAI_INVITE] : [];
  // left every team they work only in: the dead end
  if (!all.length) return { workspace: null, workspaces: [], memberOnly, workspaceEnded: "removed", invites, inTeam: false };
  const at = stored ?? places.landing;
  const current = all.find((w) => w.id === at) ?? all.find((w) => w.id === places.landing) ?? all[0];
  return {
    workspace: { ...current, capabilities: [...teamCapabilitiesOf(current.role)] },
    workspaces: all,
    memberOnly,
    // the stored team is gone until the app clears it (a switch: mockSwitchWorkspace)
    workspaceEnded: demo === "ended" && stored === null ? "removed" : null,
    invites,
    // Settings → Team: the demo's own team (`owner`), or one it works in
    inTeam: !current.own || demo === "owner",
  };
}

/** The demo answers `?team=invited`'s invite. Joining makes it a coach in Kai's Studio, working there. */
export function mockAnswerInvite(accept: boolean): void {
  if (accept) {
    store(TEAM_KEY, "coach");
    store(PLACE_KEY, "mock-ws-kai");
    store(LEFT_KEY, null);
  } else store(ANSWERED_KEY, "declined");
}

/** The demo leaves the team it works in now (kept for the tab); `lockedOut` = a team-only demo with no team left. */
export function mockLeaveTeam(): { lockedOut: boolean } {
  const teams = typeof location === "undefined" ? null : mockTeam(new URLSearchParams(location.search), { write: false });
  const here = teams?.workspace;
  if (!here || here.own) throw new Error("you're in your own account: there's no team to leave");
  store(LEFT_KEY, [...leftIds(), here.id].join(","));
  store(PLACE_KEY, null);
  const rest = (teams.workspaces ?? []).filter((w) => w.id !== here.id);
  return { lockedOut: !!teams.memberOnly && !rest.some((w) => !w.own) };
}

/** The demo switches place: kept for the tab, read on the reload that follows. */
export function mockSwitchWorkspace(id: string): void {
  try {
    sessionStorage.setItem(PLACE_KEY, id);
  } catch {
    // no storage: the switch lasts until the reload
  }
}

/**
 * Whether the demo works inside someone else's team now: the trainer mock shows that team's
 * 25-member roster (bigRoster.ts) instead of the three demo members. Read once, when the mock loads.
 */
export function mockInTeam(): boolean {
  if (typeof location === "undefined") return false;
  // read only: the layout's load keeps the tab's choice; a second reset here would undo a switch made since
  const teams = mockTeam(new URLSearchParams(location.search), { write: false });
  return !!teams?.workspace && !teams.workspace.own;
}

/**
 * Whether the demo's current team role holds `cap` (outside a team: yes). The mock API reads it
 * where the real API withholds data by role — the portal link, a credential, for an assistant.
 */
export function mockTeamCan(cap: TeamCapability): boolean {
  if (typeof location === "undefined") return true;
  const teams = mockTeam(new URLSearchParams(location.search), { write: false });
  return !teams?.workspace || teams.workspace.capabilities.includes(cap);
}
