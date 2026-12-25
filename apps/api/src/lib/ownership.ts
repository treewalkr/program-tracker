import { MEMBER_NOT_FOUND } from "./messages";
import { and, eq, isNull, or } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import {
  aiGenerations,
  aiImports,
  cardioModalities,
  cardioTemplates,
  chatMessages,
  clientMessages,
  clients,
  coachingRules,
  db,
  exerciseAliases,
  glossaryTerms,
  llmFeedback,
  periodizationSchemes,
  programExamples,
  programs,
  promptTemplates,
  roleLabels,
  sessionTypes,
  trainingGoals,
} from "@pt/db";
import { isBuiltinRole } from "@pt/shared";

/**
 * Tenant isolation in one place. Every id a request names — the `:id` in the
 * path, or a clientId/programId/generationId in the query or body — must
 * belong to the signed-in trainer. Anything else reads as 404, so trainers
 * can't probe for each other's records.
 */

type Owned = PgTable & { id: PgColumn; trainerId: PgColumn };

/** What the 404 calls each table — matches the handlers' own not-found errors. */
const NOUN = new Map<Owned, string>([
  [clients, "client"],
  [programs, "program"],
  [aiGenerations, "generation"],
  [aiImports, "import"],
  [chatMessages, "proposal"],
  [clientMessages, "client message"],
  [programExamples, "example"],
  [periodizationSchemes, "scheme"],
  [promptTemplates, "template"],
  [sessionTypes, "session type"],
  [trainingGoals, "training goal"],
  [cardioModalities, "modality"],
  [cardioTemplates, "template"],
  [coachingRules, "rule"],
  [llmFeedback, "note"],
  [roleLabels, "label"],
  [exerciseAliases, "alias"],
  [glossaryTerms, "term"],
]);

/** Route prefix → the table its `:id` / `:messageId` param points into;
 *  `skip` exempts ids that aren't rows (a built-in role label's key);
 *  `global` lets a global (null-trainer) row through — its handler answers 403 to a write. */
const PATH_OWNERS: [prefix: string, table: Owned, skip?: ((id: unknown) => boolean) | null, global?: "global"][] = [
  ["/v1/clients/", clients],
  ["/v1/programs/", programs],
  ["/v1/ai/generations/", aiGenerations],
  ["/v1/ai/imports/", aiImports],
  ["/v1/ai/chat/proposals/", chatMessages],
  ["/v1/client-messages/", clientMessages],
  ["/v1/examples/", programExamples],
  ["/v1/schemes/", periodizationSchemes],
  ["/v1/ai/prompt-templates/", promptTemplates],
  ["/v1/session-types/", sessionTypes],
  ["/v1/training-goals/", trainingGoals],
  ["/v1/modalities/", cardioModalities],
  ["/v1/cardio-templates/", cardioTemplates],
  ["/v1/ai/rules/", coachingRules],
  ["/v1/ai/feedback/notes/", llmFeedback],
  ["/v1/vocabulary/role-labels/", roleLabels, isBuiltinRole],
  ["/v1/vocabulary/aliases/", exerciseAliases, null, "global"],
  ["/v1/vocabulary/glossary/", glossaryTerms, null, "global"],
];

/** Query/body field → the table it references. */
const FIELD_OWNERS: [field: string, table: Owned][] = [
  ["clientId", clients],
  ["programId", programs],
  ["basedOnProgramId", programs],
  ["createdFromProgramId", programs],
  ["generationId", aiGenerations],
  ["goalId", trainingGoals],
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function owns(table: Owned, id: unknown, trainerId: string, global = false): Promise<boolean> {
  if (typeof id !== "string" || !UUID.test(id)) return false;
  const rows = await db
    .select({ id: table.id })
    .from(table as PgTable)
    .where(and(eq(table.id, id), global ? or(eq(table.trainerId, trainerId), isNull(table.trainerId)) : eq(table.trainerId, trainerId)))
    .limit(1);
  return rows.length > 0;
}

const fieldsOf = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** "not found"-style error for the first id the trainer doesn't own, or null. */
export async function foreignReference(
  trainerId: string,
  req: { route: string; params?: unknown; query?: unknown; body?: unknown },
): Promise<string | null> {
  const params = fieldsOf(req.params);
  const pathId = params.id ?? params.messageId;
  const owner = PATH_OWNERS.find(([prefix]) => req.route.startsWith(prefix));
  const pathTable = owner?.[1];
  if (pathTable && pathId !== undefined && !owner?.[2]?.(pathId) && !(await owns(pathTable, pathId, trainerId, owner?.[3] === "global"))) {
    return notFound(pathTable);
  }

  for (const source of [fieldsOf(req.query), fieldsOf(req.body)]) {
    for (const [field, table] of FIELD_OWNERS) {
      const id = source[field];
      if (id === undefined || id === null || id === "") continue;
      if (!(await owns(table, id, trainerId))) return notFound(table);
    }
  }
  return null;
}

const notFound = (table: Owned) => (table === clients ? MEMBER_NOT_FOUND : `${NOUN.get(table)} not found`);
