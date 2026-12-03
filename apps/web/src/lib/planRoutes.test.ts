import { describe, expect, test } from "bun:test";
import type { ClientDto, ProgramDto, TrainerApi } from "$lib/api/types";
import { draftChatHref, generateHref, newProgramHref, oldScreenRedirect, planChatHref, programHref, readBriefLink, toPlanChat } from "./planRoutes";

const q = (s = "") => new URLSearchParams(s);

describe("hrefs: the old screens, unless plan chat only", () => {
  test("old builder and both keep the old screens, with their params", () => {
    for (const mode of ["off", "both"] as const) {
      expect(generateHref(mode, "c1")).toBe("/clients/c1/generate");
      expect(generateHref(mode, "c1", { week: 3, note: "go easy" })).toBe("/clients/c1/generate?week=3&note=go%20easy");
      expect(generateHref(mode, "c1", { tpl: "strength", note: "n" })).toBe("/clients/c1/generate?tpl=strength&note=n");
      expect(generateHref(mode, "c1", { watch: true })).toBe("/clients/c1/generate?watch=1");
      expect(generateHref(mode, "c1", { fill: "p1" })).toBe("/clients/c1/generate?fill=p1");
      // the generate page finds its draft itself
      expect(generateHref(mode, "c1", { draft: "g1" })).toBe("/clients/c1/generate");
      expect(draftChatHref(mode, "c1")).toBe("/clients/c1/chat");
      expect(newProgramHref(mode, "c1")).toBe("/clients/c1/programs/new");
      expect(programHref(mode, { id: "p1", clientId: "c1" })).toBe("/programs/p1");
    }
  });

  test("plan chat only opens the plan chat on the same draft or program", () => {
    expect(generateHref("only", "c1")).toBe("/plan/c1");
    expect(generateHref("only", "c1", { draft: "g1" })).toBe("/plan/c1?draft=g1");
    expect(generateHref("only", "c1", { fill: "p1" })).toBe("/plan/c1?program=p1&brief=fill");
    // the brief's inputs come along: a week re-draft, or a block with a note or template
    expect(generateHref("only", "c1", { week: 5, note: "go easy", tpl: "t1" })).toBe("/plan/c1?brief=week&week=5&note=go%20easy&tpl=t1");
    expect(generateHref("only", "c1", { week: "5" })).toBe("/plan/c1?brief=week&week=5");
    expect(generateHref("only", "c1", { tpl: "t1", note: "deload" })).toBe("/plan/c1?brief=block&note=deload&tpl=t1");
    expect(generateHref("only", "c1", { tpl: "", note: "deload" })).toBe("/plan/c1?brief=block&note=deload");
    // a draft to review wins over a brief
    expect(generateHref("only", "c1", { draft: "g1", week: 3 })).toBe("/plan/c1?draft=g1");
    // a watch alone: the chat itself shows the running build
    expect(generateHref("only", "c1", { watch: true })).toBe("/plan/c1");
    expect(draftChatHref("only", "c1")).toBe("/plan/c1");
    expect(newProgramHref("only", "c1")).toBe("/plan/c1?hand=blank");
    expect(programHref("only", { id: "p1", clientId: "c1" })).toBe("/plan/c1?program=p1");
    expect(planChatHref("c1", { hand: "paste" })).toBe("/plan/c1?hand=paste");
  });

  test("plan chat only keeps the old screens where the plan chat can't go", () => {
    // a program with no member: a template, an example's program
    expect(programHref("only", { id: "p1", clientId: null })).toBe("/programs/p1");
    // an archived member isn't in the plan chat
    const archived = { archived: true };
    expect(toPlanChat("only", archived)).toBe(false);
    expect(generateHref("only", "c1", { ...archived, week: 2 })).toBe("/clients/c1/generate?week=2");
    expect(draftChatHref("only", "c1", archived)).toBe("/clients/c1/chat");
    expect(newProgramHref("only", "c1", archived)).toBe("/clients/c1/programs/new");
    expect(programHref("only", { id: "p1", clientId: "c1" }, archived)).toBe("/programs/p1");
  });
});

describe("oldScreenRedirect", () => {
  const member = (id: string, status: ClientDto["status"]) => ({ client: { id, status } as ClientDto, currentProgram: null, programs: [] });
  const program = (id: string, clientId: string | null) => ({ id, clientId }) as ProgramDto;
  const members: Record<string, ReturnType<typeof member>> = { c1: member("c1", "active"), old: member("old", "archived") };
  const programs: Record<string, ProgramDto> = { p1: program("p1", "c1"), tpl: program("tpl", null), gone: program("gone", "old") };

  /** A stub API that counts its calls. */
  function stub() {
    const calls: string[] = [];
    const api = {
      client: async (id: string) => {
        calls.push(`client:${id}`);
        const m = members[id];
        if (!m) throw new Error("not found");
        return m;
      },
      program: async (id: string) => {
        calls.push(`program:${id}`);
        const p = programs[id];
        if (!p) throw new Error("not found");
        return p;
      },
    } as unknown as Pick<TrainerApi, "client" | "program">;
    return { api, calls };
  }

  test("old builder and both stay, without a single call", async () => {
    for (const mode of ["off", "both"] as const) {
      const { api, calls } = stub();
      for (const screen of ["generate", "chat", "new"] as const) expect((await oldScreenRedirect(api, mode, screen, "c1", q())).to).toBeNull();
      expect((await oldScreenRedirect(api, mode, "program", "p1", q())).to).toBeNull();
      expect(calls).toEqual([]);
    }
  });

  test("plan chat only: each member screen goes to the plan chat after one read of the member", async () => {
    const { api, calls } = stub();
    expect((await oldScreenRedirect(api, "only", "generate", "c1", q())).to).toBe("/plan/c1");
    expect((await oldScreenRedirect(api, "only", "generate", "c1", q("fill=p1"))).to).toBe("/plan/c1?program=p1&brief=fill");
    expect((await oldScreenRedirect(api, "only", "generate", "c1", q("week=5&note=x%20y&tpl=t1"))).to).toBe("/plan/c1?brief=week&week=5&note=x%20y&tpl=t1");
    expect((await oldScreenRedirect(api, "only", "generate", "c1", q("tpl=t1&note=n"))).to).toBe("/plan/c1?brief=block&note=n&tpl=t1");
    expect((await oldScreenRedirect(api, "only", "generate", "c1", q("watch=1"))).to).toBe("/plan/c1");
    expect((await oldScreenRedirect(api, "only", "chat", "c1", q())).to).toBe("/plan/c1");
    expect((await oldScreenRedirect(api, "only", "new", "c1", q())).to).toBe("/plan/c1?hand=blank");
    // one read per screen opened
    expect(calls).toEqual(Array(7).fill("client:c1"));
  });

  test("plan chat only: a program goes to its member's plan chat, read once with its member", async () => {
    const { api, calls } = stub();
    const r = await oldScreenRedirect(api, "only", "program", "p1", q());
    expect(r.to).toBe("/plan/c1?program=p1");
    expect(calls).toEqual(["program:p1", "client:c1"]);
  });

  test("plan chat only stays where the plan chat can't go, and hands the page what it read", async () => {
    const { api, calls } = stub();
    const tpl = await oldScreenRedirect(api, "only", "program", "tpl", q());
    expect(tpl).toEqual({ to: null, member: null, program: programs.tpl });
    const gone = await oldScreenRedirect(api, "only", "program", "gone", q());
    expect(gone).toEqual({ to: null, member: members.old, program: programs.gone });
    const archived = await oldScreenRedirect(api, "only", "generate", "old", q());
    expect(archived).toEqual({ to: null, member: members.old, program: null });
    // a read that fails leaves the page to show its own error
    expect((await oldScreenRedirect(api, "only", "chat", "nobody", q())).to).toBeNull();
    expect((await oldScreenRedirect(api, "only", "program", "nothing", q())).to).toBeNull();
    expect(calls).toEqual(["program:tpl", "program:gone", "client:old", "client:old", "client:nobody", "program:nothing"]);
  });
});

describe("readBriefLink: the brief a plan chat URL opens", () => {
  test("each kind, with its inputs", () => {
    expect(readBriefLink(q("brief=week&week=5&note=go%20easy&tpl=t1"))).toEqual({ mode: "week", week: 5, note: "go easy", tpl: "t1" });
    expect(readBriefLink(q("brief=block&note=deload"))).toEqual({ mode: "block", note: "deload", tpl: null });
    expect(readBriefLink(q("brief=block"))).toEqual({ mode: "block", note: "", tpl: null });
    expect(readBriefLink(q("program=p1&brief=fill"))).toEqual({ mode: "fill", note: "", tpl: null });
  });

  test("none, or one it can't open", () => {
    expect(readBriefLink(q(""))).toBeNull();
    expect(readBriefLink(q("program=p1"))).toBeNull();
    expect(readBriefLink(q("brief=nope"))).toBeNull();
    expect(readBriefLink(q("brief=week"))).toBeNull();
    expect(readBriefLink(q("brief=week&week=0"))).toBeNull();
    expect(readBriefLink(q("brief=week&week=-2"))).toBeNull();
    expect(readBriefLink(q("brief=week&week=3.5"))).toBeNull();
  });

  test("what generateHref writes reads back the same", () => {
    for (const opts of [{ week: 4, note: "a & b", tpl: "t" }, { tpl: "t", note: "n" }, { fill: "p1" }]) {
      const url = new URL(generateHref("only", "c1", opts), "https://x.test");
      expect(readBriefLink(url.searchParams)).toEqual(
        opts.fill ? { mode: "fill", note: "", tpl: null } : "week" in opts ? { mode: "week", week: 4, note: "a & b", tpl: "t" } : { mode: "block", note: "n", tpl: "t" },
      );
    }
  });
});
