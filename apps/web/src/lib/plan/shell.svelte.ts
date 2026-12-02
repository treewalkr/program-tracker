import { getContext, setContext, type Snippet } from "svelte";
import type { PlanThreadDto, ProgramDto, TrainerApi } from "$lib/api/types";
import { loadPlanThreads } from "$lib/pageLoads";

/**
 * What the `/plan` layout shares with its pages: the thread list (loaded once, a row refreshed after
 * a turn), the thread drawer below 1280px, the header's lead (app menu toggle and the drawer button),
 * and the open member's New chat, which the page owns and the sidebar shows.
 */
export class PlanShell {
  threads = $state<PlanThreadDto[] | null>(null);
  error = $state<string | null>(null);
  /** The list is being (re)read: a Retry shows the skeleton, and a second load waits its turn. */
  loading = $state(false);
  drawerOpen = $state(false);
  /** The draft canvas is open beside the chat: below 1600px the thread column folds into the drawer to make room. */
  canvasOpen = $state(false);
  /** The open member page's Clear; null on `/plan` itself. */
  clear = $state<(() => void) | null>(null);
  canClear = $state(false);
  /** The open member's programs (the sidebar lists their archived ones under their row). */
  programs = $state<{ clientId: string; list: ProgramDto[] } | null>(null);
  /** Open one of the open member's programs in the panel; null on `/plan` itself. */
  openProgram = $state<((programId: string) => void) | null>(null);
  /** The open member's conversation text, for Search chats. */
  said = $state<{ clientId: string; text: string } | null>(null);

  private api: TrainerApi;
  /** The header's lead: app menu toggle, then the thread drawer button. */
  readonly lead: Snippet;

  constructor(api: TrainerApi, lead: Snippet) {
    this.api = api;
    this.lead = lead;
  }

  /** Read the thread list; also the Retry after a failed read. */
  async load() {
    if (this.loading) return;
    this.loading = true;
    this.error = null;
    try {
      this.threads = await loadPlanThreads(this.api);
    } catch (err) {
      this.error = (err as Error).message || "Couldn't load the members";
    } finally {
      this.loading = false;
    }
  }

  /** Re-read one member's row after their thread changed (a turn, New chat). */
  async refresh(clientId: string) {
    try {
      const [row] = await this.api.planThreads(clientId);
      if (!row || !this.threads) return;
      this.threads = this.threads.map((t) => (t.client.id === clientId ? row : t));
    } catch {
      // the row stays as it was; the next load fixes it
    }
  }

  thread(clientId: string | null | undefined): PlanThreadDto | null {
    return this.threads?.find((t) => t.client.id === clientId) ?? null;
  }
}

const KEY = Symbol("plan-shell");

export const setPlanShell = (shell: PlanShell) => setContext(KEY, shell);
export const planShell = () => getContext<PlanShell>(KEY);
