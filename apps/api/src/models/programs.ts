/** Programs — request/response schemas derived from the Drizzle table(s). See ./shared.ts. */
import { t } from "elysia";
import { programs } from "@pt/db/schema";
import { PROGRAM_STATUSES, type Phasing, type ProgramWeek } from "@pt/shared";
import { createInsertSchema, createSelectSchema, createUpdateSchema, nonNull, spread } from "../utility";
import { str, oneOf, as } from "./shared";

/** Narrow types only — shared by request and response schemas. */
const programRow = {
  status: as(oneOf(PROGRAM_STATUSES)),
  // zod-validated documents (ProgramWeeksDocument / Phasing) — typed, not checked here
  sessions: as(t.Unsafe<ProgramWeek[]>(t.Any())),
  phasing: as(t.Unsafe<Phasing>(t.Any())),
};
/** Write limits — request bodies only, so an older row past a limit still reads back. */
const programFields = {
  ...programRow,
  name: str({ minLength: 1, maxLength: 160 }),
  description: str({ maxLength: 2000 }),
  direction: str({ maxLength: 500 }),
};

export const ProgramInsert = createInsertSchema(programs, programFields);
export const ProgramUpdate = createUpdateSchema(programs, programFields);
export const ProgramSelect = createSelectSchema(programs, programRow);

export const ProgramModel = {
  /**
   * The API names the `sessions` column `weeks`. `goalId` absent = the goal of the program it was
   * copied from (older web builds never send one); null = no goal. The name is the server's to fill.
   */
  create: t.Object({
    ...spread(t.Pick(ProgramInsert, ["name"])),
    ...spread(t.Pick(ProgramUpdate, ["clientId", "description", "direction", "aiAssisted", "createdFromProgramId", "phasing", "goalId"])),
    weeks: ProgramInsert.properties.sessions,
  }),
  /** `baseVersion`: the version the editor opened; a save from an older one is a 409. Absent = last write wins (older web builds). */
  replace: t.Object({
    weeks: ProgramInsert.properties.sessions,
    ...spread(t.Pick(ProgramUpdate, ["phasing", "direction"])),
    baseVersion: t.Optional(ProgramSelect.properties.version),
  }),
  direction: t.Required(t.Pick(ProgramUpdate, ["direction"])),
  /** null clears the goal. */
  goal: t.Required(t.Pick(ProgramUpdate, ["goalId"])),
  /** Activating may say when Week 1 starts (YYYY-MM-DD); the previous web sends none (legacy anchor). */
  status: t.Object({
    ...spread(t.Required(t.Pick(ProgramUpdate, ["status"]))),
    startsOn: t.Optional(nonNull(ProgramUpdate.properties.startsOn)),
  }),
  startsOn: t.Object({ startsOn: nonNull(ProgramUpdate.properties.startsOn) }),
  /** `toProgramDto`: the row with `sessions` renamed to `weeks`. */
  dto: t.Object({ ...spread(t.Omit(ProgramSelect, ["sessions"])), weeks: ProgramSelect.properties.sessions }),
  /** One program (`GET /v1/programs/:id`): the dto plus the name of whoever last approved it (`approvedBy`). */
  detail: t.Object({
    ...spread(t.Omit(ProgramSelect, ["sessions"])),
    weeks: ProgramSelect.properties.sessions,
    approvedByName: t.Optional(t.Nullable(t.String())),
  }),
};
