<script lang="ts">
  import Icon from "./Icon.svelte";

  /**
   * An × icon button: a canvas or panel's close (32px; 40px on touch screens and under 981px, where
   * the canvas is a full-screen sheet) or, `small`, a notice's dismiss (24px; 40px on touch).
   * Quiet until hovered; named by `label`.
   */
  interface Props {
    /** Accessible name: "Close draft", "Dismiss". */
    label: string;
    small?: boolean;
    title?: string;
    class?: string;
    onclick: () => void;
  }

  let { label, small = false, title, class: cls = "", onclick }: Props = $props();
</script>

<button type="button" class="xclose {cls}" class:small aria-label={label} {title} {onclick}><Icon name="x" /></button>

<style>
  .xclose {
    appearance: none;
    width: 32px;
    height: 32px;
    flex: none;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--muted);
    cursor: pointer;
  }
  .xclose.small {
    width: 24px;
    height: 24px;
  }
  .xclose:hover {
    background: var(--well);
    color: var(--ink);
  }
  .xclose:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }
  .xclose :global(svg) {
    width: 14px;
    height: 14px;
  }
  @media (max-width: 980px) {
    .xclose:not(.small) {
      width: 40px;
      height: 40px;
    }
  }
  @media (pointer: coarse) {
    .xclose,
    .xclose.small {
      width: 40px;
      height: 40px;
    }
  }
</style>
