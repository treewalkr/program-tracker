<script lang="ts">
  import { onMount } from "svelte";
  import { TRAINING_GOAL_NAME_MAX } from "@pt/shared";
  import { page } from "$app/state";
  import { api } from "$lib/api";
  import type { TrainingGoalDto } from "$lib/api/types";
  import { hasDraft } from "$lib/libraryDraft";
  import { createLibraryGuard } from "$lib/libraryGuard.svelte";
  import { revealRow } from "$lib/revealRow";
  import { roleEntries } from "$lib/roleGates";
  import Button from "$lib/ui/Button.svelte";
  import ConfirmButton from "$lib/ui/ConfirmButton.svelte";
  import EmptyState from "$lib/ui/EmptyState.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import InputField from "$lib/ui/InputField.svelte";
  import InputRename from "$lib/ui/InputRename.svelte";
  import LeaveGuard from "$lib/ui/LeaveGuard.svelte";
  import Note from "$lib/ui/Note.svelte";
  import PageHead from "$lib/ui/PageHead.svelte";
  import Panel from "$lib/ui/Panel.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import SkeletonRows from "$lib/ui/SkeletonRows.svelte";

  /** A team assistant reads the goals: no add, rename, archive (the API refuses them too). */
  const canEdit = $derived(roleEntries(page.data.session).library);

  let goals = $state<TrainingGoalDto[]>([]);
  let loaded = $state(false);
  let error = $state<string | null>(null);

  let newName = $state("");
  let adding = $state(false);
  let editingId = $state<string | null>(null);
  let showArchived = $state(false);

  const live = $derived(goals.filter((g) => !g.archivedAt));
  const presets = $derived(live.filter((g) => g.presetKey));
  const own = $derived(live.filter((g) => !g.presetKey));
  const archived = $derived(goals.filter((g) => g.archivedAt));

  async function run(fn: () => Promise<void>) {
    error = null;
    try {
      await fn();
    } catch (e) {
      error = (e as Error).message;
    }
  }

  /** Set after an add, cleared when the name is typed in again. */
  let added = $state<string | null>(null);
  $effect(() => {
    if (newName) added = null;
  });
  const guard = createLibraryGuard({ dirty: () => hasDraft(newName), what: () => `The new goal “${newName.trim()}”` });

  async function add(e: SubmitEvent) {
    e.preventDefault();
    if (!newName.trim() || adding) return;
    adding = true;
    await run(async () => {
      const row = await api.createTrainingGoal(newName);
      goals = [...goals, row];
      newName = "";
      added = `Added ${row.name}.`;
      void revealRow(row.id);
    });
    adding = false;
  }

  /** Replace one row with the server's copy. */
  const patch = (g: TrainingGoalDto, change: { name?: string; archived?: boolean }) =>
    run(async () => {
      const row = await api.patchTrainingGoal(g.id, change);
      goals = goals.map((x) => (x.id === row.id ? row : x));
    });
  const remove = (g: TrainingGoalDto) =>
    run(async () => {
      await api.deleteTrainingGoal(g.id);
      goals = goals.filter((x) => x.id !== g.id);
    });

  const usage = (n: number) => (n === 0 ? "Not used yet" : `In ${n} program${n === 1 ? "" : "s"}`);

  onMount(async () => {
    await run(async () => {
      goals = await api.trainingGoals();
    });
    loaded = true;
  });
</script>

<svelte:head><title>Training goals · Program Tracker</title></svelte:head>

<PageHead title="Training goals" sub="What a block is for. Pick one per program and the AI plans around it. Members don't see it." />

{#if error}<div class="err"><Note tone="bad" role="alert">{error}</Note></div>{/if}

<Panel title="Presets" count={presets.length} class="goals-panel">
  <p class="lock-note"><Icon name="lock" /> Fixed names.{#if canEdit}{" "}Archive the ones you don't use: they leave the picker, and programs that have them keep them.{/if}</p>
  {#if !loaded}
    <SkeletonRows rows={6} dense />
  {:else if presets.length === 0}
    <EmptyState>{archived.length ? "Every preset is archived. Restore one below." : "The goals couldn't be loaded. Reload the page to try again."}</EmptyState>
  {:else}
    <ul class="rows" aria-label="Preset goals">
      {#each presets as g (g.id)}
        <li class="row">
          <span class="name static">{g.name}</span>
          <span class="use">{usage(g.usedIn)}</span>
          <div class="acts">
            {#if canEdit}<Button small variant="ghost" onclick={() => patch(g, { archived: true })} aria-label="Archive {g.name}">Archive</Button>{/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</Panel>

<Panel title="Your goals" count={own.length} class="goals-panel">
  {#if canEdit}
    <form class="panel-body add" onsubmit={add} aria-label="Add a goal of your own">
      <div class="new-name">
        <InputField label="Name" placeholder="New goal, e.g. Return to running" bind:value={newName} maxlength={TRAINING_GOAL_NAME_MAX} />
      </div>
      <Button variant="primary" type="submit" disabled={adding || !newName.trim()}>{adding ? "Adding…" : "Add goal"}</Button>
    </form>
    <p class="added" role="status">{added ?? ""}</p>
  {/if}

  {#if !loaded}
    <SkeletonRows rows={2} dense />
  {:else if own.length === 0}
    <EmptyState>None yet. Add one for anything the presets don't cover.</EmptyState>
  {:else}
    <ul class="rows" aria-label="Your goals">
      {#each own as g (g.id)}
        <li class="row" data-row={g.id}>
          {#if editingId === g.id}
            <div class="rename">
              <InputRename
                value={g.name}
                thing={g.name}
                size="row"
                maxlength={TRAINING_GOAL_NAME_MAX}
                bind:editing={() => editingId === g.id, (on) => (editingId = on ? g.id : null)}
                onsave={(name) => patch(g, { name })}
              />
            </div>
          {:else}
            {#if canEdit}
              <button class="name" type="button" onclick={() => (editingId = g.id)} title="Rename">{g.name}</button>
            {:else}
              <span class="name static">{g.name}</span>
            {/if}
            <span class="use">{usage(g.usedIn)}</span>
            <div class="acts">
              {#if canEdit}
                <Button small variant="ghost" onclick={() => (editingId = g.id)} aria-label="Rename {g.name}">Rename</Button>
                <Button small variant="ghost" onclick={() => patch(g, { archived: true })} aria-label="Archive {g.name}">Archive</Button>
                {#if g.usedIn === 0}
                  <ConfirmButton label="Delete" confirmLabel="Delete {g.name}?" onconfirm={() => remove(g)} small variant="ghost" class="danger" />
                {/if}
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if canEdit}<p class="foot-note">Renaming a goal also renames it on the programs that have it.</p>{/if}
  {/if}
</Panel>

{#if archived.length > 0}
  <section class="archived" aria-label="Archived goals">
    <button class="toggle" type="button" aria-expanded={showArchived} onclick={() => (showArchived = !showArchived)}>
      <Icon name="chevron" />
      Archived <span class="mono">{archived.length}</span>
    </button>
    {#if showArchived}
      <ul class="rows">
        {#each archived as g (g.id)}
          <li class="row">
            <span class="name static dim">{g.name}{#if g.presetKey}<Pill>Preset</Pill>{/if}</span>
            <span class="use">{usage(g.usedIn)}</span>
            <div class="acts">
              {#if canEdit}<Button small variant="ghost" onclick={() => patch(g, { archived: false })} aria-label="Restore {g.name}">Restore</Button>{/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

<LeaveGuard guard={guard.asker} />

<style>
  .err { margin-bottom: 12px; }
  :global(.goals-panel) + :global(.goals-panel) { margin-top: 16px; }

  .lock-note {
    display: flex;
    align-items: baseline;
    gap: 6px;
    margin: 0;
    padding: 8px 16px;
    border-bottom: 1px solid var(--line-soft);
    font-size: 13px;
    color: var(--muted);
  }
  .lock-note :global(svg) { width: 13px; height: 13px; flex: none; translate: 0 2px; }

  .add { display: flex; gap: 8px 12px; align-items: flex-end; flex-wrap: wrap; border-bottom: 1px solid var(--line-soft); }
  .new-name { flex: 1; min-width: 200px; max-width: 420px; }
  .added { margin: 0; padding: 0 16px; font-size: 13px; font-weight: 500; color: var(--good); }
  .added:not(:empty) { padding-block: 8px; border-bottom: 1px solid var(--line-soft); }

  .rows { list-style: none; margin: 0; padding: 0; }
  .row {
    display: grid;
    grid-template-columns: minmax(120px, 1fr) auto auto;
    align-items: center;
    gap: 12px;
    min-height: 40px;
    padding: 4px 16px;
    border-bottom: 1px solid var(--line-soft);
  }
  .rows > .row:last-child { border-bottom: none; }
  .row:hover { background: var(--well); }

  .name {
    justify-self: start;
    min-width: 0;
    padding: 2px 0;
    border: none;
    background: none;
    font: 500 14px var(--font-ui);
    color: var(--ink);
    cursor: text;
    text-align: left;
    overflow-wrap: anywhere;
  }
  .name:hover { text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; }
  .name.static { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; cursor: default; }
  .name.static:hover { text-decoration: none; }
  .name.dim { color: var(--muted); }
  .use { font-size: 12px; color: var(--muted); white-space: nowrap; }
  .acts { display: flex; gap: 4px; justify-content: flex-end; }
  .rename { grid-column: 1 / -1; max-width: 480px; }
  .foot-note { margin: 0; padding: 8px 16px; border-top: 1px solid var(--line-soft); font-size: 13px; color: var(--muted); }

  .archived { margin-top: 16px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
  .toggle {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 10px 16px;
    border: none;
    background: none;
    font: 500 13px var(--font-ui);
    color: var(--muted);
    cursor: pointer;
  }
  .toggle :global(svg) { width: 12px; height: 12px; transform: rotate(-90deg); transition: transform 120ms; }
  .toggle[aria-expanded="true"] :global(svg) { transform: none; }
  .toggle .mono { font-family: var(--font-mono); }
  .archived .rows { border-top: 1px solid var(--line-soft); }

  /* Phones: the name with its usage under it, the actions beside a preset and under an own goal. */
  @media (max-width: 640px) {
    .row { grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; padding-block: 8px; }
    .use { grid-column: 1; grid-row: 2; }
    .acts { grid-column: 2; grid-row: 1 / span 2; }
    .row[data-row] .acts { grid-column: 1 / -1; grid-row: 3; justify-content: flex-start; margin-left: -8px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .toggle :global(svg) { transition: none; }
  }
</style>
