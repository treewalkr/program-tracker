<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";
  import { onMount, tick } from "svelte";
  import { GLOSSARY_KINDS, GLOSSARY_KIND_LABELS, GLOSSARY_MEANING_MAX, GLOSSARY_TERM_MAX, type GlossaryKind } from "@pt/shared";
  import { api } from "$lib/api";
  import type { GlossaryTermDto } from "$lib/api/types";
  import { searchGlossary, termOverride } from "$lib/vocabulary";
  import Button from "$lib/ui/Button.svelte";
  import ConfirmButton from "$lib/ui/ConfirmButton.svelte";
  import EmptyState from "$lib/ui/EmptyState.svelte";
  import InputField from "$lib/ui/InputField.svelte";
  import InputSearch from "$lib/ui/InputSearch.svelte";
  import Note from "$lib/ui/Note.svelte";
  import Panel from "$lib/ui/Panel.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import SelectField from "$lib/ui/SelectField.svelte";
  import SkeletonRows from "$lib/ui/SkeletonRows.svelte";
  import LeaveGuard from "$lib/ui/LeaveGuard.svelte";
  import { createLibraryGuard } from "$lib/libraryGuard.svelte";
  import { editChanged, hasDraft } from "$lib/libraryDraft";
  import { revealRow } from "$lib/revealRow";
  import { page } from "$app/state";
  import { roleEntries } from "$lib/roleGates";

  /** A team assistant reads the vocabulary: no add, edit, override or delete (the API refuses them too). */
  const canEdit = $derived(roleEntries(page.data.session).library);

  /** Phones: placeholders vanish once typed in, so the fields keep visible labels. */
  const narrow = new MediaQuery("(max-width: 720px)", false);

  /**
   * Glossary: shorthand, techniques and equipment words the trainer uses.
   * The import reads them in its prompt; abbreviations also expand exercise
   * names for matching. Global terms are read-only — Override makes a
   * personal copy (which hides the global one) to edit.
   */
  let list = $state<GlossaryTermDto[]>([]);
  let loaded = $state(false);
  let query = $state("");
  let error = $state<string | null>(null);

  const KIND_OPTIONS = GLOSSARY_KINDS.map((k) => ({ value: k, label: GLOSSARY_KIND_LABELS[k] }));

  let draft = $state({ term: "", meaning: "", kind: "abbreviation" as GlossaryKind });
  let adding = $state(false);

  let editingId = $state<string | null>(null);
  let edit = $state({ term: "", meaning: "", kind: "abbreviation" as GlossaryKind });
  let editInput = $state<HTMLInputElement>();

  const shown = $derived(searchGlossary(list, query));
  const personalCount = $derived(list.filter((g) => g.scope === "personal").length);

  async function run(fn: () => Promise<void>) {
    error = null;
    try {
      await fn();
    } catch (e) {
      error = (e as Error).message;
    }
  }

  const reload = async () => void (list = await api.glossary());

  async function add(e: SubmitEvent) {
    e.preventDefault();
    if (!draft.term.trim() || !draft.meaning.trim() || adding) return;
    adding = true;
    await run(async () => {
      const made = await api.createGlossaryTerm({ ...draft });
      await reload();
      added = `Added ${made.term}.`;
      void revealRow(made.id);
      draft = { term: "", meaning: "", kind: draft.kind };
    });
    adding = false;
  }

  /** Set after an add, cleared when the form is typed in again. */
  let added = $state<string | null>(null);
  $effect(() => {
    if (draft.term || draft.meaning) added = null;
  });
  const editDirty = $derived(editChanged(edit, editingId ? list.find((g) => g.id === editingId) : null));
  const guard = createLibraryGuard({
    dirty: () => editDirty || hasDraft(draft.term, draft.meaning),
    what: () => (editDirty ? "Your edit to a term" : "Your new term"),
  });
  /** Cancel, Esc, or Edit on another term: asks first when the open edit changed. */
  async function closeEdit() {
    if (!editDirty || (await guard.discard())) editingId = null;
    return editingId === null;
  }

  async function startEdit(g: GlossaryTermDto) {
    if (editingId !== g.id && !(await closeEdit())) return;
    editingId = g.id;
    edit = { term: g.term, meaning: g.meaning, kind: g.kind };
    await tick();
    editInput?.focus();
  }

  const save = (g: GlossaryTermDto) =>
    run(async () => {
      const updated = await api.patchGlossaryTerm(g.id, { ...edit });
      list = list.map((x) => (x.id === g.id ? updated : x));
      editingId = null;
    });

  const remove = (g: GlossaryTermDto) =>
    run(async () => {
      await api.deleteGlossaryTerm(g.id);
      // the global term it overrode comes back
      await reload();
    });

  /** A personal copy that hides the global term, opened for editing. */
  const override = (g: GlossaryTermDto) =>
    run(async () => {
      const mine = await api.createGlossaryTerm(termOverride(g));
      await reload();
      await startEdit(mine);
    });

  onMount(async () => {
    await run(reload);
    loaded = true;
  });
</script>

{#snippet kindSelect(value: GlossaryKind, onchange: (k: GlossaryKind) => void, label: string)}
  <div class="kind"><SelectField {label} hideLabel={!narrow.current} maxWidth="none" options={KIND_OPTIONS} {value} {onchange} /></div>
{/snippet}

{#if error}<div class="err"><Note tone="bad">{error}</Note></div>{/if}

<Panel title="Glossary" count={list.length}>
  {#if canEdit}
  <form class="panel-body add" onsubmit={add} aria-label="Add a term">
    <div class="term"><InputField label="Term" hideLabel={!narrow.current} placeholder="Term, e.g. LPD" bind:value={draft.term} maxlength={GLOSSARY_TERM_MAX} /></div>
    <div class="meaning">
      <InputField label="Meaning" hideLabel={!narrow.current} placeholder="What it means, e.g. lat pulldown" bind:value={draft.meaning} maxlength={GLOSSARY_MEANING_MAX} />
    </div>
    {@render kindSelect(draft.kind, (k) => (draft.kind = k), "Kind")}
    <Button variant="primary" type="submit" disabled={adding || !draft.term.trim() || !draft.meaning.trim()}>
      {adding ? "Adding…" : "Add term"}
    </Button>
  </form>
  <p class="added" role="status">{added ?? ""}</p>
  {/if}

  <div class="search"><InputSearch label="Search the glossary" placeholder="Search terms, meanings or kinds" bind:value={query} /></div>

  {#if loaded && personalCount === 0 && !query.trim()}
    <p class="hint">
      Imports read your notes with these words in mind, and abbreviations also expand exercise names when matching. Add your own
      shorthand here, or from “New words” when an import meets one it doesn't know.
    </p>
  {/if}

  {#if !loaded}
    <SkeletonRows rows={5} dense />
  {:else if shown.length === 0}
    <EmptyState>{query.trim() ? `No term matches “${query.trim()}”.` : "No terms yet. Add your first one above."}</EmptyState>
  {:else}
    <ul class="rows">
      {#each shown as g (g.id)}
        <li class="row" data-row={g.id}>
          {#if editingId === g.id}
            <form class="edit" onsubmit={(e) => { e.preventDefault(); save(g); }} aria-label="Edit {g.term}">
              <div class="term"><InputField label="Term" hideLabel={!narrow.current} bind:input={editInput} bind:value={edit.term} maxlength={GLOSSARY_TERM_MAX} /></div>
              <div class="meaning">
                <InputField
                  label="Meaning"
                  hideLabel={!narrow.current}
                  bind:value={edit.meaning}
                  maxlength={GLOSSARY_MEANING_MAX}
                  onkeydown={(e) => { if (e.key === "Escape") void closeEdit(); }}
                />
              </div>
              {@render kindSelect(edit.kind, (k) => (edit.kind = k), "Kind")}
              <Button small variant="primary" type="submit" disabled={!edit.term.trim() || !edit.meaning.trim()}>Save</Button>
              <Button small variant="ghost" type="button" onclick={closeEdit}>Cancel</Button>
            </form>
          {:else}
            <span class="term-text">{g.term}</span>
            <span class="meaning-text">{g.meaning}</span>
            <span class="kind-text">{GLOSSARY_KIND_LABELS[g.kind]}{#if g.scope === "global"} <Pill>global</Pill>{/if}</span>
            <div class="acts">
              {#if !canEdit}
                <!-- read-only -->
              {:else if g.scope === "personal"}
                <Button small variant="ghost" onclick={() => startEdit(g)}>Edit</Button>
                <ConfirmButton label="Delete" confirmLabel="Delete “{g.term}”?" onconfirm={() => remove(g)} small variant="ghost" class="danger" />
              {:else}
                <Button small variant="ghost" onclick={() => override(g)} title="Make your own copy to edit">Override</Button>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</Panel>

<LeaveGuard guard={guard.asker} />

<style>
  /* Labelled fields on phones: buttons line up with the boxes, not the labels. */
  @media (max-width: 720px) { .add, .edit { align-items: flex-end; } }
  .added { margin: 0; padding: 0 16px; font-size: 13px; font-weight: 500; color: var(--good); }
  .added:not(:empty) { padding-block: 8px; border-bottom: 1px solid var(--line-soft); }
  .err { margin-bottom: 12px; }

  .add { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; border-bottom: 1px solid var(--line-soft); }
  .term { flex: 0 1 140px; min-width: 100px; }
  .meaning { flex: 1 1 240px; min-width: 180px; }
  .kind { width: 136px; }

  .search { padding: 8px 16px; border-bottom: 1px solid var(--line-soft); }

  .hint { margin: 0; padding: 10px 16px; font-size: 13px; color: var(--muted); border-bottom: 1px solid var(--line-soft); background: var(--well); }

  .rows { list-style: none; margin: 0; padding: 0 0 6px; }
  .row {
    display: grid;
    grid-template-columns: minmax(80px, 140px) minmax(160px, 1fr) 150px auto;
    align-items: center;
    gap: 12px;
    min-height: 40px;
    padding: 4px 16px;
    border-bottom: 1px solid var(--line-soft);
  }
  .row:last-child { border-bottom: none; }
  .term-text { font: 600 13px var(--font-mono); color: var(--ink); overflow-wrap: anywhere; }
  .meaning-text { font-size: 14px; color: var(--ink); }
  .kind-text { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
  .acts { display: flex; gap: 4px; justify-content: flex-end; min-width: 150px; }
  .edit { grid-column: 1 / -1; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }

  @media (max-width: 640px) {
    .row { grid-template-columns: auto 1fr; row-gap: 2px; }
    .meaning-text { grid-column: 1 / -1; grid-row: 2; }
    .kind-text { grid-column: 1; grid-row: 3; }
    .acts { grid-column: 2; grid-row: 3; min-width: 0; }
  }
</style>
