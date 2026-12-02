<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";

  /**
   * A dashed + button that adds a thing in place ("+ Exercise session", "+ Cardio session"), as the
   * mock draws its add rows: a blue label on a dashed hairline, 40px tall (44px on touch screens).
   * `wide` fills its cell and centres the label (two side by side in a grid).
   */
  interface Props {
    children: Snippet;
    disabled?: boolean;
    title?: string;
    wide?: boolean;
    onclick: () => void;
  }

  let { children, disabled = false, title, wide = false, onclick }: Props = $props();
</script>

<button type="button" class="addbtn" class:wide {disabled} {title} {onclick}><Icon name="plus" />{@render children()}</button>

<style>
  .addbtn {
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 40px;
    padding: 0 12px;
    border: 1px dashed var(--line);
    border-radius: 6px;
    background: var(--surface);
    color: var(--blue);
    font: 500 13px var(--font-ui);
    cursor: pointer;
  }
  .addbtn.wide {
    width: 100%;
  }
  .addbtn :global(svg) {
    width: 13px;
    height: 13px;
    flex: none;
  }
  .addbtn:hover:not(:disabled) {
    background: var(--well);
  }
  .addbtn:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }
  .addbtn:disabled {
    color: var(--faint);
    cursor: default;
  }
  @media (pointer: coarse) {
    .addbtn {
      min-height: 44px;
    }
  }
</style>
