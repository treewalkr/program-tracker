import type { GenerationDto, HrProfileDto, ProviderDto, SignalDto, TrainerApi } from "$lib/api/types";
import { buildClientStrip, stripWeeks } from "$lib/overview";
import { nextToLog } from "$lib/logRecap";

/**
 * What a trainer page reads from the API when it opens, kept out of the .svelte file so
 * pageLoads.test.ts can run the very same reads against the 3-member demo and the 25-member roster
 * and fail if a page's request count grows with the number of members (AGENTS.md › No N+1 from
 * the web). A page that needs another read adds it here, never beside the markup; never call the
 * API once per member, log or program inside these (one list endpoint for the whole set).
 */

/** Overview (`/`): every member's program, logs and portal link in one call. */
export function loadOverview(api: TrainerApi) {
  return Promise.all([api.clientsOverview(), api.providers(), api.notifications()]);
}

/**
 * Member page (`/clients/[id]`): the member, their program list and the reads its tabs open on, all
 * in one round. The side reads (chain week, HR profiles, alerts, AI drafts) fall back to empty, so
 * one failing never blanks the page.
 */
export async function loadMember(api: TrainerApi, id: string) {
  const [detail, exercises, chainWeek, hrProfiles, logs, notifications, generations] = await Promise.all([
    api.client(id),
    api.exercises(),
    api.chainWeek(id).catch(() => null),
    api.hrProfiles(id).catch(() => [] as HrProfileDto[]),
    api.sessionLogs(id),
    api.notifications().catch(() => [] as SignalDto[]),
    api.generations(id).catch(() => [] as GenerationDto[]),
  ]);
  return { detail, exercises, chainWeek, hrProfiles, logs, notifications, generations };
}

/** Log a session (`/clients/[id]/log`): the member, the catalogue and their past logs in one round, plus the modality picker. */
export async function loadLogPage(api: TrainerApi, id: string) {
  // The picker is a side read: a failure leaves it empty, nothing else.
  const modalities = api.modalities().catch(() => null);
  const [detail, exercises, pastLogs] = await Promise.all([api.client(id), api.exercises(), api.sessionLogs(id)]);
  return { detail, exercises, modalities, pastLogs };
}

/** After a log save: who to log next, read like Overview reads it, from one call for the whole roster. */
export async function loadWhosNext(api: TrainerApi, id: string, today: string) {
  const weeks = stripWeeks(new Date(), 1);
  const roster = await api.clientsOverview();
  const strips = roster.map(({ client: c, currentProgram, logs }) =>
    // This client was just logged, others that aren't training can't be next.
    c.id === id || c.status !== "active" ? buildClientStrip(c, null, [], weeks, today) : buildClientStrip(c, currentProgram, logs, weeks, today)
  );
  return nextToLog(strips, id, today);
}

/** Plan chat thread list (`/plan` layout): every member's row in one call. */
export function loadPlanThreads(api: TrainerApi) {
  return api.planThreads();
}

/**
 * Plan chat (`/plan/[clientId]`): the member's conversation, their AI drafts (the thread's draft
 * lines and Q&A context) and the model picker, in one round. The thread list beside it is the
 * layout's (`loadPlanThreads`), so it isn't read again here.
 */
export async function loadPlanChat(api: TrainerApi, id: string) {
  const [messages, generations, providers] = await Promise.all([
    api.chatMessages(id),
    api.generations(id).catch(() => [] as GenerationDto[]),
    api.providers().catch(() => [] as ProviderDto[]),
  ]);
  return { messages, generations, providers };
}
