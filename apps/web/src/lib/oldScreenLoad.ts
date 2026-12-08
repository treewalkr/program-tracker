import { redirect } from "@sveltejs/kit";
import { api } from "$lib/api";
import { planChatModeOf, type Session } from "$lib/api/auth";
import { oldScreenRedirect, type OldScreen, type OldScreenRedirect } from "$lib/planRoutes";
import { splitLang, withLang } from "$lib/portal/lang";
import { aiScreenLoadRedirect } from "$lib/featureGates";

/** What an old screen's page gets: the member and program read on the way (null = not read). */
export type OldScreenData = Pick<OldScreenRedirect, "member" | "program">;

/**
 * The `+page.ts` load of an old program-building screen (generate, Draft chat, new program, program
 * page): in plan chat only it redirects to the plan chat before the page renders, so a bookmark or
 * an older notice still lands on the same draft or program. A redirect in load replaces the old URL
 * in history, so Back never loops. Other modes make no call; see `oldScreenRedirect` for what stays.
 */
export const oldScreenLoad =
  (screen: OldScreen) =>
  async ({ params, parent, url }: { params: { id?: string }; parent: () => Promise<{ session: Session }>; url: URL }): Promise<OldScreenData> => {
    const { session } = await parent();
    // Draft chat only starts AI drafting: with AI drafts off for this account, a visit lands on the member's page.
    const off = aiScreenLoadRedirect(screen, session, params.id, url);
    if (off) redirect(307, off);
    const { lang } = splitLang(url.pathname);
    const mode = planChatModeOf(session);
    if (mode !== "only" || !params.id) return { member: null, program: null };
    const r = await oldScreenRedirect(api, mode, screen, params.id, url.searchParams);
    if (r.to) redirect(307, lang ? withLang(r.to, lang) : r.to);
    return { member: r.member, program: r.program };
  };
