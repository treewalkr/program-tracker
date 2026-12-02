import type { PlanThreadDto } from "$lib/api/types";

/** Story rows for the plan chat's thread list, as `GET /v1/plan/threads` returns them on 2 Dec 2026. */
export const STORY_NOW = Date.parse("2026-12-02T10:00:00Z");

const client = (id: string, name: string, sessionsPerWeek: number | null = 3): PlanThreadDto["client"] => ({ id, name, status: "active", sessionsPerWeek });

export const storyThreads: PlanThreadDto[] = [
  {
    client: client("cl-maya", "Maya Chen", 4),
    program: { id: "pg-maya", name: "Strength Base A", status: "active", startsOn: "2026-10-27", plannedWeeks: 6, week: 6, endsOn: "2026-12-07" },
    generation: null,
    pending: false,
    lastMessageAt: null,
  },
  { client: client("cl-ploy", "Ploy Siriwan"), program: null, generation: null, pending: false, lastMessageAt: null },
  {
    client: client("cl-ada", "Ada Lovelace"),
    program: { id: "pg-ada", name: "Accumulation", status: "active", startsOn: "2026-10-12", plannedWeeks: 6, week: null, endsOn: "2026-11-22" },
    generation: { id: "gen-ada-2", kind: "block", status: "validated", targetWeek: null, createdAt: "2026-12-01T09:00:00Z", version: 2 },
    pending: false,
    lastMessageAt: "2026-12-01T09:00:00Z",
  },
  {
    client: client("cl-nok", "Nok Siriporn", 2),
    program: { id: "pg-nok", name: "General Fitness", status: "active", startsOn: "2026-11-24", plannedWeeks: 8, week: 2, endsOn: "2027-01-18" },
    generation: { id: "gen-nok-1", kind: "week", status: "pending", targetWeek: 3, createdAt: "2026-12-02T09:58:00Z", version: 1 },
    pending: true,
    lastMessageAt: "2026-12-02T09:58:00Z",
  },
  {
    client: client("cl-jonas", "Jonas Weber"),
    program: { id: "pg-jonas", name: "Hypertrophy Block 2", status: "active", startsOn: "2026-11-19", plannedWeeks: 6, week: 2, endsOn: "2026-12-30" },
    generation: null,
    pending: false,
    lastMessageAt: "2026-11-30T18:00:00Z",
  },
];
