import { describe, expect, test } from "bun:test";
import { teamCapabilitiesOf, type TeamRole } from "@pt/shared";
import type { Session } from "./api/auth";
import { approvedByLine, mayReplaceLog, navShows, roleEntries, roleRedirect } from "./roleGates";

const inTeam = (role: TeamRole, own = false): Session => ({
  kind: "signedIn",
  trainer: { id: "t1", name: "Mia", email: "mia@x.test", avatarUrl: null, isAdmin: false },
  flags: { teams: true },
  workspace: { id: own ? "t1" : "w1", name: "Kai's Studio", own, role, capabilities: teamCapabilitiesOf(role) },
});
const solo: Session = { kind: "signedIn", trainer: { id: "t1", name: "Mia", email: "mia@x.test", avatarUrl: null, isAdmin: false } };
const assistant = inTeam("assistant");
const coach = inTeam("coach");

describe("what a role shows", () => {
  test("a solo trainer, an owner and a coach see every entry; an assistant none of the write ones", () => {
    const all = { ai: true, members: true, programs: true, library: true };
    expect(roleEntries(solo)).toEqual(all);
    expect(roleEntries(inTeam("owner", true))).toEqual(all);
    expect(roleEntries(coach)).toEqual(all);
    expect(roleEntries(assistant)).toEqual({ ai: false, members: false, programs: false, library: false });
  });

  test("the sidebar drops Plan, Templates and Coaching rules for an assistant, and nothing else", () => {
    for (const href of ["/plan", "/templates", "/rules"]) {
      expect(navShows(assistant, href)).toBe(false);
      expect(navShows(coach, href)).toBe(true);
      expect(navShows(solo, href)).toBe(true);
    }
    for (const href of ["/", "/clients", "/exercises", "/schemes", "/chains", "/feedback"]) expect(navShows(assistant, href)).toBe(true);
  });
});

describe("a direct visit to a page the role can't use", () => {
  test("an assistant lands on the page's list or the member", () => {
    expect(roleRedirect("/plan", assistant)).toBe("/clients");
    expect(roleRedirect("/plan/c1", assistant)).toBe("/clients");
    expect(roleRedirect("/templates", assistant)).toBe("/");
    expect(roleRedirect("/rules", assistant)).toBe("/");
    expect(roleRedirect("/clients/new", assistant)).toBe("/clients");
    expect(roleRedirect("/clients/c1/chat", assistant)).toBe("/clients/c1");
    expect(roleRedirect("/clients/c1/generate", assistant)).toBe("/clients/c1");
    expect(roleRedirect("/clients/c1/message", assistant)).toBe("/clients/c1");
    expect(roleRedirect("/clients/c1/programs/new", assistant)).toBe("/clients/c1");
  });

  test("an assistant keeps the pages it can read and the log", () => {
    for (const path of ["/", "/clients", "/clients/c1", "/clients/c1/log", "/programs/p1", "/exercises", "/planner", "/templatesx"]) {
      expect(roleRedirect(path, assistant)).toBeNull();
    }
  });

  test("a coach and a solo trainer are never sent away", () => {
    for (const path of ["/plan", "/templates", "/rules", "/clients/new", "/clients/c1/chat", "/clients/c1/programs/new"]) {
      expect(roleRedirect(path, coach)).toBeNull();
      expect(roleRedirect(path, solo)).toBeNull();
    }
  });
});

describe("approved by", () => {
  const byKai = { approvedBy: "t2", approvedByName: "Kai Tan" };
  test("names who put the program live, with teams on", () => {
    expect(approvedByLine(assistant, byKai)).toBe("Approved by Kai Tan");
    expect(approvedByLine(inTeam("owner", true), byKai)).toBe("Approved by Kai Tan");
  });

  test("your own approval: nothing in your own account, 'you' in a team's", () => {
    const byMe = { approvedBy: "t1", approvedByName: "Mia" };
    expect(approvedByLine(inTeam("owner", true), byMe)).toBeNull();
    expect(approvedByLine(coach, byMe)).toBe("Approved by you");
  });

  test("no line with teams off, signed out, or no approver", () => {
    expect(approvedByLine(solo, byKai)).toBeNull();
    expect(approvedByLine({ kind: "signedOut" }, byKai)).toBeNull();
    expect(approvedByLine(coach, { approvedBy: null, approvedByName: null })).toBeNull();
    expect(approvedByLine(coach, { approvedBy: "t2", approvedByName: null })).toBeNull();
  });
});

describe("replacing a log", () => {
  test("an assistant replaces only a log they entered; a coach, an owner and a solo trainer any", () => {
    const own = { loggedBy: "trainer", enteredBy: "t1" };
    const others = [{ loggedBy: "trainer", enteredBy: "t2" }, { loggedBy: "client", enteredBy: null }, { loggedBy: "trainer", enteredBy: null }, undefined];
    expect(mayReplaceLog(assistant, own)).toBe(true);
    for (const log of others) {
      expect(mayReplaceLog(assistant, log)).toBe(false);
      for (const s of [coach, solo, inTeam("owner", true)]) expect(mayReplaceLog(s, log)).toBe(true);
    }
  });
});
