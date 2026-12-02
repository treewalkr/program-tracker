<script lang="ts">
  import { tick } from "svelte";
  import { TEMPLATE_CONTENT_MAX } from "@pt/shared";
  import type { InstructionTemplateDto } from "$lib/api/types";
  import Button from "$lib/ui/Button.svelte";
  import ConfirmButton from "$lib/ui/ConfirmButton.svelte";
  import InputField from "$lib/ui/InputField.svelte";
  import InputNote from "$lib/ui/InputNote.svelte";

  /**
   * "Manage templates" inside a brief: the trainer's own rule templates, each with Edit (name and
   * text) and Delete, as the Templates page has them. The built-in ones are read-only, so they
   * aren't listed. A deleted template is off in every brief.
   */
  interface Props {
    /** The trainer's own templates (no built-ins). */
    templates: InstructionTemplateDto[];
    onsave: (id: string, input: { name: string; content: string }) => Promise<unknown>;
    ondelete: (id: string) => Promise<unknown>;
  }

  let { templates, onsave, ondelete }: Props = $props();
  const uid = $props.id();

  let editing = $state<string | null>(null);
  let name = $state("");
  let content = $state("");
  let busy = $state<string | null>(null);
  let error = $state<{ id: string; message: string } | null>(null);
  let root = $state<HTMLDivElement | null>(null);

  const focusIn = async (selector: string) => {
    await tick();
    root?.querySelector<HTMLElement>(selector)?.focus();
  };

  function edit(t: InstructionTemplateDto) {
    editing = t.id;
    name = t.name;
    content = t.content;
    void focusIn(`#${uid}-name-${t.id}`);
  }

  /** Runs a change; `fn` may return where focus goes next, moved once the buttons are enabled again. */
  async function run(id: string, fn: () => Promise<string | void>) {
    busy = id;
    error = null;
    let next: string | void = undefined;
    try {
      next = await fn();
    } catch (e) {
      error = { id, message: (e as Error).message || "Not saved" };
    } finally {
      busy = null;
    }
    if (next) await focusIn(next);
  }

  const save = (t: InstructionTemplateDto) =>
    run(t.id, async () => {
      await onsave(t.id, { name: name.trim(), content: content.trim() });
      editing = null;
      return `[data-tpl-edit="${t.id}"]`;
    });

  const remove = (t: InstructionTemplateDto) =>
    run(t.id, async () => {
      const ids = templates.map((x) => x.id);
      const next = ids[ids.indexOf(t.id) + 1] ?? ids[ids.indexOf(t.id) - 1] ?? null;
      await ondelete(t.id);
      return next ? `[data-tpl-edit="${next}"]` : "[data-tpl-all]";
    });
</script>

<div class="tman" role="region" aria-label="Your templates" bind:this={root}>
  <h5>Your templates <span class="cnt">{templates.length}</span></h5>
  {#if templates.length === 0}
    <p class="none">None of your own yet. Write a note and save it as a template, or add one on Templates.</p>
  {/if}
  <ul>
    {#each templates as t (t.id)}
      <li class="tpl">
        {#if editing === t.id}
          <form
            class="edit"
            onsubmit={(e) => {
              e.preventDefault();
              void save(t);
            }}
          >
            <InputField id="{uid}-name-{t.id}" label="Name" maxlength={120} bind:value={name} disabled={busy === t.id} />
            <InputNote label="Rule text" rows={3} maxRows={10} mono maxlength={TEMPLATE_CONTENT_MAX} countFrom={Math.round(TEMPLATE_CONTENT_MAX * 0.9)} bind:value={content} disabled={busy === t.id} />
            <div class="acts">
              <Button small variant="primary" type="submit" disabled={busy === t.id || !name.trim() || !content.trim()}>{busy === t.id ? "Saving…" : "Save"}</Button>
              <Button small variant="ghost" onclick={() => ((editing = null), void focusIn(`[data-tpl-edit="${t.id}"]`))}>Cancel</Button>
            </div>
          </form>
        {:else}
          <div class="body">
            <strong>{t.name}</strong>
            <p>{t.content}</p>
          </div>
          <span class="acts">
            <Button small variant="ghost" data-tpl-edit={t.id} disabled={busy === t.id} onclick={() => edit(t)}>Edit<span class="sr-only">: {t.name}</span></Button>
            <ConfirmButton small variant="ghost" class="danger" label="Delete" confirmLabel="Really delete?" subject={t.name} disabled={busy === t.id} onconfirm={() => remove(t)} />
          </span>
        {/if}
        {#if error?.id === t.id}<span class="err" role="alert">{error.message}</span>{/if}
      </li>
    {/each}
  </ul>
  <a class="all" href="/templates" data-tpl-all>Built-in ones and adding new ones on Templates →</a>
</div>

<style>
  .tman {
    display: grid;
    gap: 6px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--well);
    min-width: 0;
  }
  h5 {
    margin: 0;
    font: 600 12px/1.4 var(--font-ui);
  }
  .cnt {
    font-weight: 400;
    color: var(--muted);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .tpl {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 6px 10px;
    padding: 8px 0;
    border-top: 1px solid var(--line-soft);
  }
  .tpl:first-child {
    border-top: 0;
  }
  .body {
    flex: 1 1 220px;
    min-width: 0;
  }
  .body strong {
    font: 600 13px/1.4 var(--font-ui);
  }
  .body p {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--muted);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .acts {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .edit {
    display: grid;
    gap: 6px;
    width: 100%;
  }
  .none,
  .err {
    margin: 0;
    font-size: 12px;
    color: var(--muted);
  }
  .err {
    color: var(--bad);
  }
  .all {
    justify-self: start;
    font-size: 12px;
  }
  @media (max-width: 720px), (pointer: coarse) {
    .all {
      min-height: 40px;
      display: inline-flex;
      align-items: center;
    }
  }
</style>
