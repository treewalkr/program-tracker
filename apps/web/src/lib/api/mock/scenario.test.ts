import { afterEach, describe, expect, test } from "bun:test";
import { mockAccess, mockAnswerInvite, mockFeatures, mockFlags, mockLeaveTeam, mockSwitchWorkspace, mockTeam, mockTeamCan } from "./scenario";

const q = (s: string) => new URLSearchParams(s);

describe("mockFlags", () => {
  const g = globalThis as { sessionStorage?: unknown };
  afterEach(() => delete g.sessionStorage);

  test("off by default; ?flags=plan_chat switches the plan chat on", () => {
    expect(mockFlags(q(""))).toEqual({ impersonation: false, planChat: false, planChatMode: "off" });
    expect(mockFlags(q("flags=plan_chat"))).toEqual({ impersonation: false, planChat: true, planChatMode: "both" });
    expect(mockFlags(q("flags=other,plan_chat")).planChat).toBe(true);
    expect(mockFlags(q("flags=off")).planChat).toBe(false);
  });

  test("?flags=plan_chat_only makes the plan chat replace the old builder", () => {
    expect(mockFlags(q("flags=plan_chat_only"))).toEqual({ impersonation: false, planChat: true, planChatMode: "only" });
    expect(mockFlags(q("flags=plan_chat,plan_chat_only")).planChatMode).toBe("only");
  });

  test("kept for the tab until ?flags=off", () => {
    const store = new Map<string, string>();
    g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
    expect(mockFlags(q("flags=plan_chat")).planChat).toBe(true);
    expect(mockFlags(q("")).planChat).toBe(true);
    expect(mockFlags(q("flags=off")).planChat).toBe(false);
    expect(mockFlags(q("")).planChat).toBe(false);
    expect(mockFlags(q("flags=plan_chat_only")).planChatMode).toBe("only");
    expect(mockFlags(q("")).planChatMode).toBe("only");
  });
});

describe("mockAccess", () => {
  const g = globalThis as { sessionStorage?: unknown };
  afterEach(() => delete g.sessionStorage);

  test("the demo is the admin unless ?role= picks another", () => {
    expect(mockAccess(q(""))).toEqual({});
    expect(mockAccess(q("role=support"))).toEqual({
      platformRole: "support",
      capabilities: ["trainers.read", "impersonate.view", "feedback.answer"],
    });
    expect(mockAccess(q("role=trainer"))).toEqual({ platformRole: null, capabilities: [] });
    expect(mockAccess(q("role=admin")).capabilities).toContain("roles.manage");
    expect(mockAccess(q("role=owner"))).toEqual({});
  });

  test("kept for the tab until ?role=off", () => {
    const store = new Map<string, string>();
    g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
    expect(mockAccess(q("role=support")).platformRole).toBe("support");
    expect(mockAccess(q("")).platformRole).toBe("support");
    expect(mockAccess(q("role=off"))).toEqual({});
    expect(mockAccess(q(""))).toEqual({});
  });
});

describe("mockFeatures", () => {
  const g = globalThis as { sessionStorage?: unknown };
  afterEach(() => delete g.sessionStorage);
  const ALL_ON = { aiDrafts: true, imports: true, clientPortal: true };

  test("every feature on by default; ?features=-name turns one off", () => {
    expect(mockFeatures(q(""))).toEqual(ALL_ON);
    expect(mockFeatures(q("features=-imports,-ai_drafts,-client_portal"))).toEqual({ aiDrafts: false, imports: false, clientPortal: false });
    expect(mockFeatures(q("features=-imports"))).toEqual({ ...ALL_ON, imports: false });
    expect(mockFeatures(q("features=imports, -nope ,plan_chat"))).toEqual(ALL_ON);
    expect(mockFeatures(q("features=off"))).toEqual(ALL_ON);
  });

  test("kept for the tab until ?features=off", () => {
    const store = new Map<string, string>();
    g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
    expect(mockFeatures(q("features=-client_portal")).clientPortal).toBe(false);
    expect(mockFeatures(q("")).clientPortal).toBe(false);
    expect(mockFeatures(q("features=off")).clientPortal).toBe(true);
    expect(mockFeatures(q(""))).toEqual(ALL_ON);
  });
});

describe("mockTeam", () => {
  const g = globalThis as { sessionStorage?: unknown };
  afterEach(() => delete g.sessionStorage);
  const storage = () => {
    const store = new Map<string, string>();
    g.sessionStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    };
  };

  test("no team by default; each ?team= demo has two places, so the switcher shows", () => {
    expect(mockTeam(q(""))).toBeNull();
    expect(mockTeam(q("team=nope"))).toBeNull();
    const coach = mockTeam(q("team=coach"))!;
    expect(coach.workspaces?.map((w) => [w.name, w.own, w.role])).toEqual([
      ["You (demo)", true, "owner"],
      ["Kai's Studio", false, "coach"],
    ]);
    expect(coach.workspace).toMatchObject({ name: "Kai's Studio", role: "coach" });
    expect(coach.workspace?.capabilities).not.toContain("workspace.manage");
    expect(mockTeam(q("team=owner"))!.workspace).toMatchObject({ own: true, role: "owner" });
    expect(mockTeam(q("team=assistant"))!.workspace?.capabilities).toEqual(["logs.write", "assessments.write"]);
    const only = mockTeam(q("team=member-only"))!;
    expect(only.memberOnly).toBe(true);
    expect(only.workspaces?.some((w) => w.own)).toBe(false);
  });

  test("kept for the tab until ?team=off; a switch holds until the next ?team=", () => {
    storage();
    expect(mockTeam(q("team=coach"))!.workspace?.name).toBe("Kai's Studio");
    mockSwitchWorkspace("mock-ws-own");
    expect(mockTeam(q(""))!.workspace).toMatchObject({ own: true, role: "owner" });
    expect(mockTeam(q("team=coach"))!.workspace?.name).toBe("Kai's Studio");
    expect(mockTeam(q("team=off"))).toBeNull();
    expect(mockTeam(q(""))).toBeNull();
  });

  test("?team=ended: back in your own account with the note, until the app clears the dead team", () => {
    storage();
    const ended = mockTeam(q("team=ended"))!;
    expect(ended.workspace).toMatchObject({ own: true, role: "owner" });
    expect(ended.workspaces).toHaveLength(1);
    expect(ended.workspaceEnded).toBe("removed");
    mockSwitchWorkspace("mock-ws-own");
    expect(mockTeam(q(""))!.workspaceEnded).toBeNull();
    expect(mockTeam(q("team=ended"))!.workspaceEnded).toBe("removed");
    // the mock API's read-only look at the same URL leaves a clear made since alone
    mockSwitchWorkspace("mock-ws-own");
    expect(mockTeam(q("team=ended"), { write: false })!.workspace?.own).toBe(true);
    expect(mockTeam(q(""))!.workspaceEnded).toBeNull();
  });

  test("Settings → Team shows inside a team: the owner's own, or one the demo works in", () => {
    expect(mockTeam(q("team=owner"))!.inTeam).toBe(true);
    expect(mockTeam(q("team=coach"))!.inTeam).toBe(true);
    expect(mockTeam(q("team=ended"))!.inTeam).toBe(false);
  });

  test("?team=invited: a solo demo with Kai's invite until it is answered", () => {
    storage();
    const invited = mockTeam(q("team=invited"))!;
    expect(invited.workspaces).toHaveLength(1);
    expect(invited.invites).toEqual([expect.objectContaining({ workspaceId: "mock-ws-kai", name: "Kai's Studio", role: "coach" })]);
    mockAnswerInvite(false);
    expect(mockTeam(q(""))!.invites).toEqual([]);
    // joined: a coach in Kai's Studio, working there
    expect(mockTeam(q("team=invited"))!.invites).toHaveLength(1);
    mockAnswerInvite(true);
    expect(mockTeam(q(""))!.workspace).toMatchObject({ id: "mock-ws-kai", role: "coach" });
  });
});

describe("the demo leaves a team", () => {
  const g = globalThis as { location?: unknown; sessionStorage?: unknown };
  afterEach(() => {
    delete g.location;
    delete g.sessionStorage;
  });
  const at = (search: string) => {
    g.location = { search: "" };
    const store = new Map<string, string>();
    g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
    mockTeam(q(search));
  };

  test("a coach leaves Kai's Studio: back in their own account, which they can't leave", () => {
    at("team=coach");
    expect(mockLeaveTeam()).toEqual({ lockedOut: false });
    const after = mockTeam(q(""))!;
    expect(after.workspace).toMatchObject({ own: true });
    expect(after.workspaces).toHaveLength(1);
    expect(() => mockLeaveTeam()).toThrow("no team to leave");
  });

  test("team-only: leaving one team lands in the other; leaving the last is the dead end", () => {
    at("team=member-only");
    expect(mockLeaveTeam()).toEqual({ lockedOut: false });
    expect(mockTeam(q(""))!.workspace).toMatchObject({ name: "Mia's Gym" });
    expect(mockLeaveTeam()).toEqual({ lockedOut: true });
    expect(mockTeam(q(""))!.workspace).toBeNull();
    // a fresh ?team= starts over
    expect(mockTeam(q("team=member-only"))!.workspace).toMatchObject({ name: "Kai's Studio" });
  });
});

describe("mockTeam flags", () => {
  test("?flags=teams turns teams on alone", () => {
    expect(mockFlags(q("flags=teams")).teams).toBe(true);
    expect(mockFlags(q("")).teams).toBeUndefined();
  });
});

describe("the demo team role's capabilities", () => {
  const g = globalThis as { location?: unknown; sessionStorage?: unknown };
  afterEach(() => {
    delete g.location;
    delete g.sessionStorage;
  });
  const at = (search: string) => {
    g.location = { search };
    const store = new Map<string, string>();
    g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
  };

  test("an assistant lacks clients.write; a coach, an owner and no team have it", () => {
    at("?team=assistant");
    expect(mockTeamCan("clients.write")).toBe(false);
    expect(mockTeamCan("logs.write")).toBe(true);
    for (const search of ["?team=coach", "?team=owner", ""]) {
      at(search);
      expect(mockTeamCan("clients.write")).toBe(true);
    }
  });
});
