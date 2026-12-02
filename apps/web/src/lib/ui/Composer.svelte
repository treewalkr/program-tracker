<script lang="ts">
  import type { Snippet } from "svelte";
  import { tick } from "svelte";
  import Icon from "./Icon.svelte";

  /**
   * A chat composer, as Claude and ChatGPT draw theirs: a framed box with the message on top and a
   * row of tools under it (an optional round + attach button, a model menu or other `tools`, then
   * Send). The + is a control height across (`--field-h`: 32px, 40px on touch screens and phones).
   * Return adds a line (on an iPad keyboard it's the only way to, and a stray send costs an AI call);
   * ⌘/Ctrl+Return sends, as does the Send button. The box grows with the text up to `maxHeight`.
   * 16px type on phones and touch screens, so iOS doesn't zoom on focus.
   */
  interface Props {
    value?: string;
    placeholder?: string;
    /** Accessible name of the message box. */
    label?: string;
    /** Send stays off (a reply is on its way, or nothing to send to yet). */
    busy?: boolean;
    disabled?: boolean;
    maxlength?: number;
    /** Grown height cap in px; past it the box scrolls. */
    maxHeight?: number;
    /** The landing's larger shadow. */
    raised?: boolean;
    onsend: (text: string) => void;
    /** Left of the tools row: a round + button (attach, paste notes) runs this. */
    onattach?: () => void;
    /** The + button's accessible name. */
    attachLabel?: string;
    /** The + button's tooltip. */
    attachTitle?: string;
    /** The tools row after attach: a model menu, chips. */
    tools?: Snippet;
    /** The textarea, for focusing from outside. */
    textarea?: HTMLTextAreaElement | null;
  }

  let {
    value = $bindable(""),
    placeholder = "",
    label = "Message",
    busy = false,
    disabled = false,
    maxlength = 2000,
    maxHeight = 220,
    raised = false,
    onsend,
    onattach,
    attachLabel = "Attach",
    attachTitle,
    tools,
    textarea = $bindable(null),
  }: Props = $props();

  const modKey = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl";
  const canSend = $derived(!!value.trim() && !busy && !disabled);

  function grow() {
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, maxHeight)}px`;
  }

  // Restored or cleared text resizes the box too, not only typing.
  $effect(() => {
    void value;
    tick().then(grow);
  });

  function send() {
    if (!canSend) return;
    onsend(value.trim());
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) {
      e.preventDefault();
      send();
    }
  }
</script>

<div class="composer" class:raised class:disabled>
  <textarea
    bind:this={textarea}
    bind:value
    oninput={grow}
    {onkeydown}
    rows="1"
    {maxlength}
    {placeholder}
    {disabled}
    enterkeyhint="enter"
    aria-label={label}
  ></textarea>
  <div class="row">
    {#if onattach}
      <button type="button" class="attach" aria-label={attachLabel} title={attachTitle} {disabled} onclick={onattach}><Icon name="plus" /></button>
    {/if}
    {@render tools?.()}
    <span class="grow"></span>
    <span class="kbd" aria-hidden="true">{modKey} ⏎</span>
    <button type="button" class="send" aria-label="Send" title={`Send (${modKey} Return)`} disabled={!canSend} onclick={send}>
      <Icon name="arrow-up" />
    </button>
  </div>
</div>

<style>
  .composer {
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--bg);
    box-shadow: 0 1px 2px rgba(31, 35, 40, 0.06);
    transition: border-color 0.15s, box-shadow 0.15s;
  }
  .composer.raised {
    box-shadow: 0 1px 2px rgba(31, 35, 40, 0.06), 0 6px 18px rgba(31, 35, 40, 0.06);
  }
  .composer:focus-within {
    border-color: var(--blue);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
  .composer.disabled {
    background: var(--well);
  }
  textarea {
    display: block;
    width: 100%;
    min-height: 56px;
    border: 0;
    outline: none;
    resize: none;
    background: transparent;
    padding: 14px 16px 4px;
    font: 400 var(--field-font, 15px) / 1.55 var(--font-ui);
    color: var(--ink);
    caret-color: var(--blue);
  }
  textarea::placeholder {
    color: var(--muted);
    opacity: 1;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 6px 8px 8px;
    min-width: 0;
  }
  .grow {
    flex: 1;
  }
  .attach {
    appearance: none;
    flex: none;
    width: var(--field-h, 32px);
    height: var(--field-h, 32px);
    border: 1px solid var(--line);
    border-radius: 99px;
    display: grid;
    place-items: center;
    background: var(--bg);
    color: var(--muted);
    cursor: pointer;
  }
  .attach :global(svg) {
    width: 15px;
    height: 15px;
  }
  .attach:hover:not(:disabled) {
    background: var(--well);
    color: var(--ink);
  }
  .attach:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }
  .attach:disabled {
    color: var(--faint);
    cursor: default;
  }
  .kbd {
    margin-right: 6px;
    font: 500 11px/1 var(--font-mono);
    color: var(--faint);
    white-space: nowrap;
  }
  .send {
    appearance: none;
    flex: none;
    width: 34px;
    height: 34px;
    border: 0;
    border-radius: 99px;
    display: grid;
    place-items: center;
    background: var(--ink);
    color: var(--bg);
    cursor: pointer;
    transition: opacity 0.15s;
  }
  .send :global(svg) {
    width: 17px;
    height: 17px;
    stroke-width: 2;
  }
  .send:hover:not(:disabled) {
    opacity: 0.88;
  }
  .send:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }
  .send:disabled {
    background: var(--well-2);
    color: var(--faint);
    cursor: default;
  }
  /* Touch: a 40px Send (the + follows --field-h), and no keyboard hint where there's rarely a keyboard. */
  @media (max-width: 720px), (pointer: coarse) {
    .send {
      width: 40px;
      height: 40px;
    }
    .kbd {
      display: none;
    }
  }
</style>
