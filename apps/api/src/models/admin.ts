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
  /**
   * A trainer's platform role; null clears it (an ordinary trainer again). Required, so
   * not the column's update schema (optional there); the shared PLATFORM_ROLES keep it in step.
   */
  setRole: t.Object({ role: t.Nullable(oneOf(PLATFORM_ROLES)) }),
  /** A flag's new value; the route checks it is one this flag takes. `on` is the older on/off body. */
  setFlag: t.Object({ value: t.Optional(oneOf(ALL_FLAG_VALUES)), on: t.Optional(t.Boolean()) }),
  /** A trainer's feature override; null = inherit. The route checks it is one this feature takes. */
  setFeature: t.Object({ value: t.Nullable(t.String({ maxLength: 20 })) }),
};
