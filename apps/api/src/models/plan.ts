/** Plan chat — the thread list's response schema, picked from the Drizzle tables. See ./shared.ts. */
import { t } from "elysia";
import { aiGenerations, chatMessages, clients } from "@pt/db/schema";
import { CLIENT_STATUSES, GENERATION_KINDS, GENERATION_STATUSES } from "@pt/shared";
import { createSelectSchema, spread } from "../utility";
import { ProgramSelect } from "./programs";
import { as, oneOf } from "./shared";

const ClientSelect = createSelectSchema(clients, { status: as(oneOf(CLIENT_STATUSES)) });
const GenerationSelect = createSelectSchema(aiGenerations, {
  kind: as(oneOf(GENERATION_KINDS)),
  status: as(oneOf(GENERATION_STATUSES)),
});
const ChatSelect = createSelectSchema(chatMessages);

const ThreadClient = t.Pick(ClientSelect, ["id", "name", "status", "sessionsPerWeek"]);
const ThreadProgramRow = t.Pick(ProgramSelect, ["id", "name", "status", "startsOn"]);
const ThreadGenerationRow = t.Pick(GenerationSelect, ["id", "kind", "status", "targetWeek", "createdAt"]);

/** The member's program: the active one, else the newest draft, else the newest archived. */
const ThreadProgram = t.Object({
  ...spread(ThreadProgramRow),
  /** Weeks in the program document. Not a column. */
  plannedWeeks: t.Integer(),
  /** Today's block week while active; null otherwise. Not a column. */
  week: t.Union([t.Integer(), t.Null()]),
  /** The block's last day while active (YYYY-MM-DD); null otherwise. Not a column. */
  endsOn: ProgramSelect.properties.startsOn,
});

/** The member's newest AI draft. */
const ThreadGeneration = t.Object({
  ...spread(ThreadGenerationRow),
  /** 1-based length of its revision chain (v1 = the first draft). Not a column. */
  version: t.Integer(),
});

export const PlanModel = {
  /** `?clientId=` narrows the list to that one member (a row refresh). */
  threadsQuery: t.Object({ clientId: t.Optional(ClientSelect.properties.id) }),
  thread: t.Object({
    client: ThreadClient,
    program: t.Union([ThreadProgram, t.Null()]),
    generation: t.Union([ThreadGeneration, t.Null()]),
    /** The newest AI draft is still being written (pending and younger than the 15-minute stale cut-off). */
    pending: t.Boolean(),
    /** The newest message the thread shows (cleared ones don't count); null for an empty thread. */
    lastMessageAt: t.Union([ChatSelect.properties.createdAt, t.Null()]),
  }),
};

export const PlanThreads = t.Array(PlanModel.thread);
