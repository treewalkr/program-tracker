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
 * The pick a member's chat shows: the pickers follow the draft under review once (`follow` is the
 * entry to record in `followed`); otherwise `base`, the pick shown now, stays.
 */
export function memberPick(
  draft: (Pick<GenerationDto, "providerId" | "model" | "effort"> & { id: string }) | null,
  base: ModelPick,
  followed: ReadonlyMap<string, ModelPick | null>,
  providers: readonly ProviderDto[],
): { pick: ModelPick; follow?: { id: string; pick: ModelPick | null } } {
  if (!draft || followed.has(draft.id)) return { pick: base };
  const pick = draftPick(draft, providers);
  return { pick: pick ?? base, follow: { id: draft.id, pick } };
}
