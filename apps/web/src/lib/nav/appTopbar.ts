import { getContext, setContext, type Snippet } from "svelte";

/**
 * The app's page-top toggle (menu and guide search), handed to a full-bleed page that draws its
 * own header (the plan chat), so the toggle sits in that header instead of floating over it.
 */
const KEY = Symbol("app-topbar");

export function setAppTopbar(get: () => Snippet) {
  setContext(KEY, get);
}

/** The toggle snippet, or null outside the app shell (Storybook, tests). */
export function appTopbar(): Snippet | null {
  return getContext<(() => Snippet) | undefined>(KEY)?.() ?? null;
}
