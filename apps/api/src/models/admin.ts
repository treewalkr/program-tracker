/** Admin — request/response schemas derived from the Drizzle table(s). See ./shared.ts. */
import { t } from "elysia";
import { spread } from "../utility";
import { PLATFORM_ROLES } from "@pt/shared";
import { ALL_FLAG_VALUES } from "../lib/flags";
import { TrainerInsert, TrainerUpdate, oneOf } from "./shared";

export const AdminModel = {
  invite: t.Pick(TrainerInsert, ["name", "email"]),
  /** `disabled` toggles the server-owned `disabledAt` stamp. */
  editTrainer: t.Object({ ...spread(t.Pick(TrainerUpdate, ["name"])), disabled: t.Optional(t.Boolean()) }),
  /** A flag's new value; the route checks it is one this flag takes. `on` is the older on/off body. */
  /** A trainer's platform role; null clears it (an ordinary trainer again). */
  setRole: t.Object({ role: t.Nullable(oneOf(PLATFORM_ROLES)) }),
  setFlag: t.Object({ value: t.Optional(oneOf(ALL_FLAG_VALUES)), on: t.Optional(t.Boolean()) }),
};
