import type { GenerationDto, ProviderDto } from "$lib/api/types";

/** The model menu's pick: "" model or effort = the provider's default. Remembered on this device, shared with Draft chat. */
export interface ModelPick {
  providerId: string;
  model: string;
  effort: string;
}

/** The model a draft was written with, as the menu holds it; null when its provider is gone. */
export function draftPick(d: Pick<GenerationDto, "providerId" | "model" | "effort">, providers: readonly ProviderDto[]): ModelPick | null {
  const p = providers.find((x) => x.id === d.providerId);
  if (!p) return null;
  return {
    providerId: p.id,
    model: d.model === p.model || !p.models.includes(d.model) ? "" : d.model,
    effort: d.effort && p.effortLevels?.includes(d.effort) ? d.effort : "",
  };
}

/**
 * The pick a member's chat shows. With a draft under review the pickers follow the model that wrote
 * it, once per visit: `follow` is the entry to record in `followed` (null = its provider is gone).
 * A draft followed before shows what it showed then, or, once the trainer picked on it (null in
 * `followed`), the trainer's own pick. No draft: the trainer's own pick. A followed pick is never
 * the trainer's own: the page saves only what the trainer picks.
 */
export function memberPick(
  draft: (Pick<GenerationDto, "providerId" | "model" | "effort"> & { id: string }) | null,
  own: ModelPick,
  followed: ReadonlyMap<string, ModelPick | null>,
  providers: readonly ProviderDto[],
): { pick: ModelPick; follow?: { id: string; pick: ModelPick | null } } {
  if (!draft) return { pick: own };
  if (followed.has(draft.id)) return { pick: followed.get(draft.id) ?? own };
  const pick = draftPick(draft, providers);
  return { pick: pick ?? own, follow: { id: draft.id, pick } };
}
