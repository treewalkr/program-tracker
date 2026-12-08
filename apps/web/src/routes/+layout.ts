import { redirect } from "@sveltejs/kit";
import { apiMode } from "$lib/api";
import { authApi, safeReturnTo, toLogin, type Session } from "$lib/api/auth";
import { setWorkspaceId } from "$lib/api/workspace";
import { mockAccess, mockFeatures, mockFlags, mockTeam } from "$lib/api/mock/scenario";
import { isPortalPath } from "$lib/portal/gate";
import { roleRedirect } from "$lib/roleGates";
import { prefixed, rememberLang } from "$lib/portal/i18n.svelte";
import { splitLang, withLang } from "$lib/portal/lang";

export const ssr = false;
export const prerender = false;

/**
 * Every page lives under /en or /th: an unprefixed URL (an old link, an
 * emailed magic link) redirects first. Then live mode is gated on a Google
 * session; mock (demo) mode stays open.
 */
export const load = async ({ url }): Promise<{ session: Session }> => {
  const { lang, path } = splitLang(url.pathname);
  if (!lang) redirect(307, prefixed(url));
  rememberLang(lang);

  // the client portal has its own gate (routes/me/+layout.ts) and never needs a trainer
  if (isPortalPath(path)) return { session: { kind: "open" } };
  if (apiMode !== "live") {
    // `?team=`: the demo inside a team (its switcher, its roster); teams on with it
    const teams = mockTeam(url.searchParams);
    const flags = mockFlags(url.searchParams);
    const session: Session = {
      kind: "open",
      flags: teams ? { ...flags, teams: true } : flags,
      features: mockFeatures(url.searchParams),
      ...mockAccess(url.searchParams),
      ...teams,
    };
    // the demo that left every team it works only in (`?team=member-only`): the same dead end
    const noTeam = teams?.workspace === null;
    if (noTeam && path !== "/no-team") redirect(307, withLang("/no-team", lang));
    if (!noTeam && path === "/no-team") redirect(307, withLang("/", lang));
    const roleTo = roleRedirect(path, session);
    if (roleTo) redirect(307, withLang(roleTo, lang));
    return { session };
  }

  const session = await authApi.session();
  const onLogin = path === "/login";
  if (session.kind === "signedOut" && !onLogin) redirect(307, toLogin(url));
  if (session.kind !== "signedOut" && onLogin) redirect(307, withLang(safeReturnTo(url.searchParams.get("returnTo")), lang));
  // teams: every call says which account this tab works in (the stale-tab guard)
  setWorkspaceId(session.kind === "signedIn" ? session.workspace?.id : null);
  // a team-only person with no team has no account to show: the dead end, and only there
  const noTeam = session.kind === "signedIn" && session.workspace === null;
  if (noTeam && path !== "/no-team") redirect(307, withLang("/no-team", lang));
  if (!noTeam && path === "/no-team") redirect(307, withLang("/", lang));
  // a page this team role can't use (an assistant on Templates, a member's AI screens): where it goes
  const roleTo = roleRedirect(path, session);
  if (roleTo) redirect(307, withLang(roleTo, lang));
  return { session };
};
