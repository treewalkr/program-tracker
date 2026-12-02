<script lang="ts">
  import { deloadRulesText, type DeloadSettings } from "@pt/shared";
  import { api } from "$lib/api";
  import type { ClientDto } from "$lib/api/types";
  import { clientDeload } from "$lib/draftReview";
  import ProfileSection from "./ProfileSection.svelte";
  import DeloadRuleFields from "./DeloadRuleFields.svelte";
  import Button from "$lib/ui/Button.svelte";

  /**
   * The client's deload rule: their own override, or the trainer's default.
   * Edit opens the same five knobs as Settings; "Use my default" drops the override.
   * `section` is the plan chat's look: a section of the brief or the block plan (a heading, the
   * rule, Edit) that says what the rule replaces and links to the trainer's default; the member
   * page keeps its profile section.
   */
  interface Props {
    client: ClientDto;
    /** The plan chat's section in place of the member page's profile section. */
    section?: boolean;
    /** The server's updated client after a save or reset. */
    onchange: (client: ClientDto) => void;
  }

  let { client, section = false, onchange }: Props = $props();

  const own = $derived(client.deloadSettings ?? null);
  const rule = $derived(clientDeload(client));
  const first = $derived(client.name.split(/\s+/)[0] || "This member");
  const uid = $props.id();

  let editing = $state(false);
  let draft = $state<DeloadSettings>({ ...clientDeload(null) });
  let busy = $state(false);
  let error = $state<string | null>(null);

  function edit() {
    draft = { ...$state.snapshot(rule) };
    error = null;
    editing = true;
  }

  async function run(call: () => Promise<ClientDto>) {
    busy = true;
    error = null;
    try {
      onchange(await call());
      editing = false;
    } catch (err) {
      error = (err as Error).message || "Could not save";
    } finally {
      busy = false;
    }
  }
</script>

{#snippet body()}
  {#if editing}
    {#if section}<span class="who" class:own>{own ? "Own rule" : "Uses your default"}</span>{/if}
    <DeloadRuleFields bind:value={draft} idPrefix="{uid}-deload" disabled={busy} />
    <div class="acts">
      {#if error}<p class="err" role="alert">{error}</p>{/if}
      {#if own}
        <Button small variant="ghost" type="button" disabled={busy} onclick={() => run(() => api.resetClientDeload(client.id))}>Use my default</Button>
      {/if}
      <Button small variant="ghost" type="button" disabled={busy} onclick={() => (editing = false)}>Cancel</Button>
      <Button small type="button" disabled={busy} onclick={() => run(() => api.setClientDeload(client.id, $state.snapshot(draft)))}>
        {busy ? "Saving…" : "Save rule"}
      </Button>
    </div>
    {#if section}<p class="hint">Saves {first}'s own rule, so every later draft and the Deload button use it too.</p>{/if}
  {:else}
    <div class="row">
      <p class="now">
        <span class="who" class:own>{own ? "Own rule" : "Uses your default"}</span>
        <span class="text">{deloadRulesText(rule)}</span>
      </p>
      <Button small type="button" onclick={edit}>Edit</Button>
    </div>
  {/if}
{/snippet}

{#if section}
  <section class="dl-sec" aria-labelledby="{uid}-h">
    <h4 id="{uid}-h">Deload rule</h4>
    {@render body()}
    <p class="hint">The deload rule replaces any deload numbers written in your rule templates. <a href="/settings/coaching">Edit my default…</a></p>
  </section>
{:else}
  <ProfileSection title="Deload rule" purpose="what their deload weeks do">
    {@render body()}
  </ProfileSection>
{/if}

<style>
  .row { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .now { margin: 0; display: flex; flex-direction: column; gap: 2px; font-size: 13px; line-height: 1.5; min-width: 0; flex: 1 1 220px; }
  .who { font-size: 12px; font-weight: 600; color: var(--muted); }
  .who.own { color: var(--blue); }
  .text { color: var(--ink); overflow-wrap: anywhere; }
  .acts { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
  .acts .err { margin-right: auto; color: var(--bad); font-size: 12px; }

  .dl-sec { display: grid; gap: 10px; min-width: 0; font-size: 13px; }
  .dl-sec h4 { margin: 0; font: 600 13px/1.3 var(--font-ui); }
  .hint { margin: 0; font-size: 12px; line-height: 1.5; color: var(--muted); }
  /* A link inside a line of text is underlined, not told apart by colour alone. */
  .hint a { text-decoration: underline; text-underline-offset: 2px; }
  @media (max-width: 720px), (pointer: coarse) {
    .hint a { display: inline-flex; align-items: center; min-height: 40px; }
  }
</style>
