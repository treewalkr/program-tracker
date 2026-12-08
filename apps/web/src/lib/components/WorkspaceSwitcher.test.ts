import { describe, expect, test } from "bun:test";
import { render } from "svelte/server";
import type { Session, SessionWorkspace } from "$lib/api/auth";
import { brandSubLabel, sessionWorkspaces, showSwitcher, workspaceEndedNote, workspaceOptions } from "$lib/workspaces";
import WorkspaceSwitcher from "./WorkspaceSwitcher.svelte";

const own: SessionWorkspace = { id: "me", name: "Mia Wong", own: true, role: "owner" };
const kai: SessionWorkspace = { id: "kai", name: "Kai's Studio", own: false, role: "coach" };

describe("workspace switcher", () => {
  test("options come from the session: your account first, then each team with the role", () => {
    expect(workspaceOptions([own, kai])).toEqual([
      { value: "me", label: "Your account", hint: undefined },
      { value: "kai", label: "Kai's Studio", hint: "coach" },
    ]);
  });

  test("hidden with one place to work, shown with two", () => {
    expect(showSwitcher(undefined)).toBe(false);
    expect(showSwitcher([own])).toBe(false);
    expect(showSwitcher([kai])).toBe(false);
    expect(showSwitcher([own, kai])).toBe(true);
  });

  test("the sub-label names the team; a solo trainer's reads as it always did", () => {
    expect(brandSubLabel(null)).toBe("Trainer workspace");
    expect(brandSubLabel(own)).toBe("Trainer workspace");
    expect(brandSubLabel(kai)).toBe("Kai's Studio");
  });

  test("an older API or a signed-out session has no workspaces", () => {
    const old = { kind: "signedIn", trainer: { id: "t", name: "T", email: "t@x", avatarUrl: null, isAdmin: false } } as Session;
    expect(sessionWorkspaces(old)).toEqual({ current: null, all: [] });
    expect(sessionWorkspaces({ kind: "signedOut" })).toEqual({ current: null, all: [] });
  });

  test("the button reads the key and the current team; compact reads it out", () => {
    const body = render(WorkspaceSwitcher, { props: { workspaces: [own, kai], current: kai, onswitch: () => {} } }).body;
    expect(body).toContain("Team");
    expect(body).toContain("Kai's Studio");
    const rail = render(WorkspaceSwitcher, { props: { workspaces: [own, kai], current: own, compact: true, onswitch: () => {} } }).body;
    expect(rail).toContain('aria-label="Team, Your account"');
  });
});

describe("a team that stopped applying", () => {
  const signedIn = (extra: Partial<Extract<Session, { kind: "signedIn" }>>): Session => ({
    kind: "signedIn",
    trainer: { id: "me", name: "Mia Wong", email: "mia@example.com", avatarUrl: null, isAdmin: false },
    ...extra,
  });
  const at = (w: SessionWorkspace) => ({ ...w, capabilities: [] });

  test("says why, once, and switches to where the session is now", () => {
    expect(workspaceEndedNote(signedIn({ workspace: at(own), workspaceEnded: "removed" }))).toEqual({
      text: "You're in your own account now: you were removed from the team.",
      to: null,
    });
    expect(workspaceEndedNote(signedIn({ workspace: at(own), workspaceEnded: "disabled" }))?.text).toBe(
      "You're in your own account now: the team was closed.",
    );
    expect(workspaceEndedNote(signedIn({ workspace: at(own), workspaceEnded: "flag_off" }))?.text).toBe(
      "You're in your own account now: teams were turned off.",
    );
    // a team-only person lands in another team: the switch stores that one
    expect(workspaceEndedNote(signedIn({ workspace: at(kai), workspaceEnded: "removed", memberOnly: true }))).toEqual({
      text: "You're in Kai's Studio now: you were removed from the team.",
      to: "kai",
    });
  });

  test("nothing when the team still applies, for the no-team dead end, or signed out", () => {
    expect(workspaceEndedNote(signedIn({ workspace: at(kai), workspaceEnded: null }))).toBeNull();
    expect(workspaceEndedNote(signedIn({ workspace: null, workspaceEnded: "removed" }))).toBeNull();
    expect(workspaceEndedNote(signedIn({}))).toBeNull();
    expect(workspaceEndedNote({ kind: "signedOut" })).toBeNull();
    expect(workspaceEndedNote(undefined)).toBeNull();
  });
});
