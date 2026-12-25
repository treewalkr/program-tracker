/** Clients — request/response schemas derived from the Drizzle table(s). See ./shared.ts. */
import { t } from "elysia";
import { clients, sessionLogs, setLogs } from "@pt/db/schema";
import {
  BODYWEIGHT_KG_RANGE,
  CARDIO_TARGET_UNITS,
  CLIENT_EXPERIENCES,
  CLIENT_SEXES,
  CLIENT_STATUSES,
  HEIGHT_CM_RANGE,
  PHONE_MAX,
  type CardioLog,
  type CardioTarget,
  type DeloadSettings,
  type OneRepMaxes as OneRepMaxesType,
  type SessionFlag,
} from "@pt/shared";
import { createInsertSchema, createSelectSchema, createUpdateSchema, spread } from "../utility";
import { ProgramModel } from "./programs";
import { str, oneOf, as } from "./shared";

const Day = t.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" });
const IsoWeekday = t.Integer({ minimum: 1, maximum: 7 });

/** exerciseId → { kg, date } (mirrors shared `OneRepMaxes`). */
const OneRepMaxes = t.Record(
  t.String({ minLength: 1 }),
  t.Object({ kg: t.Number({ exclusiveMinimum: 0, maximum: 600 }), date: Day }),
  { maxProperties: 200 }
);

/** Narrow types only — shared by request and response schemas. */
const clientRow = {
  status: as(oneOf(CLIENT_STATUSES)),
  experience: as(oneOf(CLIENT_EXPERIENCES)),
  sex: as(oneOf(CLIENT_SEXES)),
  trainingDays: as(t.Unsafe<number[]>(t.Any())),
  cardioTarget: as(t.Unsafe<CardioTarget>(t.Any())),
  cardioDays: as(t.Unsafe<number[]>(t.Any())),
  oneRepMaxes: as(t.Unsafe<OneRepMaxesType>(t.Any())),
  deloadSettings: as(t.Unsafe<DeloadSettings>(t.Any())),
};

/** Write limits — request bodies only. `deloadSettings` has its own zod-validated route. */
const clientFields = {
  ...clientRow,
  name: str({ minLength: 1, maxLength: 120 }),
  /** `""` is accepted and stored as NULL by the route. */
  email: as(t.Union([t.String({ format: "email" }), t.Literal("")])),
  goals: str({ maxLength: 2000 }),
  limitations: str({ maxLength: 2000 }),
  sessionsPerWeek: as(IsoWeekday),
  trainingDays: as(t.Array(IsoWeekday, { uniqueItems: true })),
  cardioTarget: as(t.Object({ unit: oneOf(CARDIO_TARGET_UNITS), value: t.Integer({ minimum: 1, maximum: 10000 }) })),
  cardioDays: as(t.Array(IsoWeekday, { uniqueItems: true, maxItems: 7 })),
  longRunDay: as(IsoWeekday),
  oneRepMaxes: as(OneRepMaxes),
  birthDate: as(Day),
  bodyweightKg: as(t.Number({ minimum: BODYWEIGHT_KG_RANGE.min, maximum: BODYWEIGHT_KG_RANGE.max })),
  heightCm: as(t.Number({ minimum: HEIGHT_CM_RANGE.min, maximum: HEIGHT_CM_RANGE.max })),
  startedOn: as(Day),
  phone: str({ maxLength: PHONE_MAX }),
};

export const ClientInsert = createInsertSchema(clients, clientFields);
export const ClientUpdate = createUpdateSchema(clients, clientFields);
const ClientSelectRow = createSelectSchema(clients, clientRow);
/** Portal columns stay out of the client row; `/v1/clients/:id/portal` reports them. */
const ClientSelect = t.Omit(ClientSelectRow, ["portalEnabledAt", "portalGoogleSub", "portalToken", "portalLastSeenAt", "portalPermissions"]);

// The home overview reads only what the week strips use — a log (with its flags: a session skipped
// whole is told by them) without its notes, readiness, prescription snapshot or review, a set with only the slot that tells a timed hold.
const OverviewLogRow = createSelectSchema(sessionLogs, { cardio: as(t.Unsafe<CardioLog>(t.Any())), flags: as(t.Unsafe<SessionFlag[]>(t.Any())) });
/** `serializeSets` turns the numeric weight into a number. */
const OverviewSetRow = createSelectSchema(setLogs, { weightKg: as(t.Number()) });
const OverviewSet = t.Pick(OverviewSetRow, ["programExerciseId", "exerciseId", "type", "weightKg", "reps"]);
const OverviewLog = t.Object({
  ...spread(t.Pick(OverviewLogRow, ["programId", "programSessionId", "date", "kind", "cardio", "flags"])),
  sets: t.Array(OverviewSet),
});

/** Optional client fields a trainer sets on create and edit. */
const clientWritable = [
  "email",
  "goals",
  "limitations",
  "sessionsPerWeek",
  "trainingDays",
  "cardioTarget",
  "cardioDays",
  "longRunDay",
  "oneRepMaxes",
  "experience",
  "birthDate",
  "sex",
  "bodyweightKg",
  "heightCm",
  "startedOn",
  "phone",
] as const;

/** `clientDto`: the row plus the deload rule that applies to it. */
const ClientDto = t.Object({ ...spread(ClientSelect), effectiveDeload: t.Unsafe<DeloadSettings>(t.Any()) });

export const ClientModel = {
  create: t.Object({
    ...spread(t.Pick(ClientInsert, ["name"])),
    ...spread(t.Pick(ClientUpdate, clientWritable)),
  }),
  update: t.Pick(ClientUpdate, ["name", "status", ...clientWritable]),
  dto: ClientDto,
  /** One home-overview row: the client, their active program, newest logs and portal link. */
  overview: t.Object({
    client: ClientDto,
    currentProgram: t.Nullable(ProgramModel.dto),
    logs: t.Array(OverviewLog),
    /** The member's portal is on, even when this caller may not have its link. */
    portalEnabled: t.Boolean(),
    /** The portal access link; null while the portal is off, for a role without clients.write, and during a "View as". */
    portalLink: t.Nullable(t.String()),
  }),
};
