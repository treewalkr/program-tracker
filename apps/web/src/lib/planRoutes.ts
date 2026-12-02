import type { PlanChatMode } from "$lib/api/auth";
import type { ClientDto, ProgramDto, TrainerApi } from "$lib/api/types";

/**
 * Where the program-building links go. In plan chat only (Settings › Features) the old screens
 * give way to the plan chat, so every link to them goes through here:
 *
 * | Old screen                         | Plan chat only                               |
 * |------------------------------------|----------------------------------------------|
 * | `/clients/:id/generate` (AI draft) | `/plan/:id`, with `?draft=` a draft, or a brief: `?brief=week&week=…`, `?brief=block` (a note or template), `?program=…&brief=fill` |
 * | `/clients/:id/chat` (Draft chat)   | `/plan/:id`                                  |
 * | `/clients/:id/programs/new`        | `/plan/:id?hand=blank`                       |
 * | `/programs/:pid`                   | `/plan/:clientId?program=:pid`               |
 *
 * The plan chat can't open everything, so these stay on the old screen in every mode:
 * - a program with no member (a template or an example's program);
 * - an archived member's screens: the plan chat lists only members who aren't archived.
 *
 * The old pages redirect too (their `+page.ts`), for bookmarks and older notices: see `oldScreenRedirect`.
 */

/** What the plan chat needs to know about a member: an archived one stays on the old screens. */
export interface MemberRef {
  archived?: boolean;
}

/** Whether a member's links go to the plan chat: plan chat only, and the member isn't archived. */
export const toPlanChat = (mode: PlanChatMode, member: MemberRef = {}): boolean => mode === "only" && !member.archived;

/** `path?k=v&…` with the empty values left out, encoded as the old links were (`%20`, not `+`). */
const withQuery = (path: string, query: Record<string, string | null | undefined>): string => {
  const s = Object.entries(query)
    .filter((e): e is [string, string] => e[1] != null && e[1] !== "")
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  return s ? `${path}?${s}` : path;
};

/**
 * A brief card the plan chat opens from its URL, filled in (`readBriefLink`): `?brief=block|week|fill`,
 * `week=<n>` (week only), `note=<text>` and `tpl=<instruction template id>` (block and week). A fill
 * brief fills the program in `?program=`, which opens beside it, when that is the live program.
 */
export type BriefLink =
  | { mode: "block"; note: string; tpl: string | null }
  | { mode: "week"; week: number; note: string; tpl: string | null }
  | { mode: "fill"; note: string; tpl: null };

/** The brief's own params: the plan chat strips them (replaceState) once the brief has opened. */
export const BRIEF_PARAMS = ["brief", "week", "note", "tpl"] as const;

/** The brief a plan chat URL asks for; null = none, or one it can't open (a week brief with no week number). */
export function readBriefLink(q: URLSearchParams): BriefLink | null {
  const note = q.get("note")?.trim() ?? "";
  const tpl = q.get("tpl")?.trim() || null;
  switch (q.get("brief")) {
    case "block":
      return { mode: "block", note, tpl };
    case "week": {
      const raw = q.get("week") ?? "";
      const week = /^\d+$/.test(raw) ? Number(raw) : 0;
      return week > 0 ? { mode: "week", week, note, tpl } : null;
    }
    case "fill":
      return { mode: "fill", note, tpl: null };
    default:
      return null;
  }
}

/** The member's plan chat; `draft` opens a draft in the canvas, `program` a saved program, `hand` a hand-built draft, `brief` a brief card. */
export const planChatHref = (
  clientId: string,
  open: { draft?: string | null; program?: string | null; hand?: "blank" | "paste" | null; brief?: BriefLink | null } = {},
): string => {
  const b = open.brief;
  return withQuery(`/plan/${clientId}`, {
    draft: open.draft,
    program: open.program,
    hand: open.hand,
    brief: b?.mode,
    week: b?.mode === "week" ? String(b.week) : null,
    note: b?.note,
    tpl: b?.tpl,
  });
};

/** The brief an old generate link stands for: a week re-draft, a fill, or a block with a note or template; null = the chat itself. */
function briefOf(opts: GenerateOpts): BriefLink | null {
  const note = opts.note ?? "";
  const tpl = opts.tpl || null;
  if (opts.fill) return { mode: "fill", note: "", tpl: null };
  const week = opts.week == null ? 0 : Number(opts.week);
  if (Number.isInteger(week) && week > 0) return { mode: "week", week, note, tpl };
  if (note || tpl) return { mode: "block", note, tpl };
  return null;
}

export interface GenerateOpts extends MemberRef {
  /** The draft to open (plan chat only; the generate page finds the newest one itself). */
  draft?: string | null;
  /** Fill this program's remaining weeks. */
  fill?: string | null;
  /** Re-draft this week, with a note and an instruction template (generate page only). */
  week?: number | string | null;
  note?: string | null;
  tpl?: string | null;
  /** Watch a running draft (generate page only: the plan chat shows a running build on its own). In plan chat only, week, note and tpl open a brief card. */
  watch?: boolean;
}

/** AI Generate, or the plan chat in plan chat only. */
export function generateHref(mode: PlanChatMode, clientId: string, opts: GenerateOpts = {}): string {
  if (toPlanChat(mode, opts)) return planChatHref(clientId, opts.draft ? { draft: opts.draft } : { program: opts.fill, brief: briefOf(opts) });
  return withQuery(`/clients/${clientId}/generate`, {
    tpl: opts.tpl,
    week: opts.week == null ? null : String(opts.week),
    fill: opts.fill,
    note: opts.note,
    watch: opts.watch ? "1" : null,
  });
}

/** Draft chat ("Ask AI"), or the plan chat in plan chat only. */
export const draftChatHref = (mode: PlanChatMode, clientId: string, member: MemberRef = {}): string =>
  toPlanChat(mode, member) ? planChatHref(clientId) : `/clients/${clientId}/chat`;

/** Write a program by hand, or a blank hand-built draft in the plan chat in plan chat only. */
export const newProgramHref = (mode: PlanChatMode, clientId: string, member: MemberRef = {}): string =>
  toPlanChat(mode, member) ? planChatHref(clientId, { hand: "blank" }) : `/clients/${clientId}/programs/new`;

/** A program's page, or its member's plan chat with it open in plan chat only. A program with no member keeps its page. */
export const programHref = (mode: PlanChatMode, program: { id: string; clientId: string | null }, member: MemberRef = {}): string =>
  program.clientId && toPlanChat(mode, member) ? planChatHref(program.clientId, { program: program.id }) : `/programs/${program.id}`;

/** The old screens that redirect in plan chat only. */
export type OldScreen = "generate" | "chat" | "new" | "program";

type MemberDetail = Awaited<ReturnType<TrainerApi["client"]>>;

/** What an old screen's load learned on the way: the page reuses it instead of asking again. */
export interface OldScreenRedirect {
  /** Where to go instead (an app path, no language prefix); null = stay on the old screen. */
  to: string | null;
  /** The member, read to see whether they're archived (null = not read, or it failed). */
  member: MemberDetail | null;
  /** The program (`program` screen only). */
  program: ProgramDto | null;
}

const archived = (c: Pick<ClientDto, "status">) => c.status === "archived";

/**
 * Where an old screen goes in plan chat only, from its URL: one read of the member (two for a
 * program: the program for its member, then the member), and none in other modes. A read that
 * fails leaves the old screen to show its own error.
 */
export async function oldScreenRedirect(
  api: Pick<TrainerApi, "client" | "program">,
  mode: PlanChatMode,
  screen: OldScreen,
  id: string,
  search: URLSearchParams,
): Promise<OldScreenRedirect> {
  const stay = { to: null, member: null, program: null };
  if (mode !== "only") return stay;
  if (screen === "program") {
    const program = await api.program(id).catch(() => null);
    if (!program?.clientId) return { ...stay, program };
    const member = await api.client(program.clientId).catch(() => null);
    if (!member || archived(member.client)) return { to: null, member, program };
    return { to: programHref(mode, program), member, program };
  }
  const member = await api.client(id).catch(() => null);
  if (!member || archived(member.client)) return { ...stay, member };
  const to =
    screen === "generate"
      ? generateHref(mode, id, { draft: search.get("draft"), fill: search.get("fill"), week: search.get("week"), note: search.get("note"), tpl: search.get("tpl") })
      : screen === "chat"
        ? draftChatHref(mode, id)
        : newProgramHref(mode, id);
  return { to, member, program: null };
}
