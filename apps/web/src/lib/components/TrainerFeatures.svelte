<script lang="ts">
  import { onMount } from "svelte";
  import { FEATURE_INFO, FEATURE_VALUE_LABELS, type TrainerFeature } from "@pt/shared";
  import type { TrainerFeatures, TrainerFeatureState } from "$lib/api/admin";
  import SelectField from "$lib/ui/SelectField.svelte";
  import type { SelectOption } from "$lib/ui/select/options";
  import Pill from "$lib/ui/Pill.svelte";
  import Note from "$lib/ui/Note.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Skeleton from "$lib/ui/Skeleton.svelte";

  /**
   * One trainer's features (Platform → Trainers, admins with `flags.manage`): for each, what they
   * get now and a picker — Default (follow the setting for every trainer) or a value for this
   * trainer alone. Loads when opened, so the trainer list never grows a request per row.
   */
  interface Props {
    trainerId: string;
    trainerName: string;
    load: (id: string) => Promise<TrainerFeatures>;
    save: (id: string, feature: TrainerFeature, value: string | null) => Promise<TrainerFeatures>;
    /** Saved: the row's summary follows. */
    onsaved?: (features: TrainerFeatures) => void;
  }

  let { trainerId, trainerName, load, save, onsaved }: Props = $props();

  /** undefined = loading. */
  let feats = $state<TrainerFeatures | undefined>(undefined);
  let loadError = $state<string | null>(null);
  let saving = $state<TrainerFeature | null>(null);
  let saveError = $state<{ feature: TrainerFeature; text: string } | null>(null);
  /** Bumped to redraw a picker on the stored value after a failed save. */
  let rev = $state<Partial<Record<TrainerFeature, number>>>({});
  let said = $state("");

  const first = $derived(trainerName.trim().split(/\s+/)[0] || trainerName);
  const INHERIT = "inherit";
  const valueLabel = (f: TrainerFeature, v: string) => (FEATURE_VALUE_LABELS[f] as Record<string, string>)[v] ?? v;

  function options(s: TrainerFeatureState): SelectOption[] {
    return [
      { value: INHERIT, label: `Default (${valueLabel(s.feature, s.global)})`, description: "Follows the setting for every trainer" },
      ...s.values.map((v) => ({ value: v, label: valueLabel(s.feature, v), description: `${first} only` })),
    ];
  }

  /** What the trainer gets now, and why. */
  function source(s: TrainerFeatureState): string {
    if (s.killed) return `Forced off on the server (${s.feature.toUpperCase()}=off)`;
    if (s.override) return `Set for ${first}`;
    return "Everyone's default";
  }

  /** The plan chat drafts with AI: with AI writing off its links fall back to the old builder. */
  const planChatNeedsAi = $derived.by(() => {
    const f = feats?.features;
    const plan = f?.find((x) => x.feature === "plan_chat");
    const ai = f?.find((x) => x.feature === "ai_drafts");
    return !!plan && plan.value !== "off" && ai?.value === "off";
  });

  async function fetchState() {
    loadError = null;
    try {
      feats = await load(trainerId);
    } catch (err) {
      loadError = (err as Error).message || "Couldn't load";
    }
  }

  async function pick(s: TrainerFeatureState, choice: string) {
    const value = choice === INHERIT ? null : choice;
    if (value === s.override) return;
    saving = s.feature;
    saveError = null;
    try {
      feats = await save(trainerId, s.feature, value);
      onsaved?.(feats);
      const now = feats.features.find((x) => x.feature === s.feature);
      said = "";
      said = `${FEATURE_INFO[s.feature].label} for ${first}: ${value === null ? "default" : valueLabel(s.feature, value)}${now ? `, ${valueLabel(s.feature, now.value).toLowerCase()} now` : ""}`;
    } catch (err) {
      saveError = { feature: s.feature, text: (err as Error).message || "Couldn't save" };
      rev[s.feature] = (rev[s.feature] ?? 0) + 1;
    } finally {
      saving = null;
    }
  }

  onMount(fetchState);
</script>

<section class="feats" aria-label="Features for {trainerName}">
  <p class="sr-only" role="status" aria-live="polite">{said}</p>
  {#if loadError}
    <Note tone="bad">
      Couldn't load {first}'s features — {loadError}.
      <Button small onclick={fetchState}>Try again</Button>
    </Note>
  {:else if !feats}
    <ul class="rows" aria-busy="true">
      {#each [0, 1, 2, 3] as i (i)}
        <li><span class="what"><Skeleton shape="line" h="12px" w="min(220px, 70%)" /></span><Skeleton h="var(--field-h, 32px)" w="160px" /></li>
      {/each}
    </ul>
  {:else}
    <ul class="rows">
      {#each feats.features as s (s.feature)}
        <li>
          <div class="what">
            <div class="line">
              <strong>{FEATURE_INFO[s.feature].label}</strong>
              <Pill tone={s.value === "off" ? "neutral" : "good"}>{valueLabel(s.feature, s.value)}</Pill>
              <span class="src" class:killed={s.killed}>{source(s)}</span>
            </div>
            <p class="subtle">{FEATURE_INFO[s.feature].description}</p>
            {#if s.feature === "plan_chat" && planChatNeedsAi}
              <p class="subtle warn">AI writing is off for {first}, so their plan chat links open the old builder.</p>
            {/if}
            {#if saveError?.feature === s.feature}<p class="err" role="alert">Couldn't save — {saveError.text}</p>{/if}
          </div>
          <div class="pick">
            {#key rev[s.feature] ?? 0}
              <SelectField
                label="{FEATURE_INFO[s.feature].label} for {trainerName}"
                hideLabel
                compact
                maxWidth="190px"
                options={options(s)}
                value={s.override ?? INHERIT}
                disabled={saving === s.feature}
                onchange={(v) => pick(s, v)}
              />
            {/key}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .feats {
    border: 1px solid var(--line-soft);
    border-radius: 6px;
    background: var(--well);
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .rows li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    padding: 10px 12px;
    font-size: 13px;
  }
  .rows li + li {
    border-top: 1px solid var(--line-soft);
  }
  .what {
    flex: 1 1 240px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .line strong {
    font-weight: 600;
  }
  .src {
    color: var(--muted);
    font-size: 12px;
  }
  .src.killed,
  .warn {
    color: var(--warn);
  }
  .subtle {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
  }
  .err {
    margin: 0;
    color: var(--bad);
    font-size: 12px;
  }
  /* One width for every picker, so the column lines up. */
  .pick {
    flex: 0 0 190px;
    max-width: 100%;
  }
</style>
