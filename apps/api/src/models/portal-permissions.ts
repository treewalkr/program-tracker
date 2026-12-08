import { t } from "elysia";
import type { PortalPermissions } from "@pt/shared";

/**
 * Per-client portal permissions. The body is nested JSON owned by the shared
 * zod schema (`PortalPermissions`, safeParsed in the handler); the DTO is the
 * full merged set, every key present.
 */
export const PortalPermissionsModel = {
  body: t.Unsafe<PortalPermissions>(t.Any()),
  dto: t.Object({ log: t.Boolean(), nextWeek: t.Boolean(), history: t.Boolean() }),
};

