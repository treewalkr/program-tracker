<script lang="ts">
  import { formatElapsed } from '$lib/generation';
  import Skeleton from './Skeleton.svelte';

  /** No `startedAt` = still loading: the static chrome renders, the data shimmers. */
  interface Props {
    startedAt?: string;
    providerLabel?: string;
    model?: string;
    /** The status line: "Writing week 4…" (default: the next-block wording). */
    title?: string;
    /** The line under it: where the draft goes while the trainer is away. */
    note?: string;
  }

  let {
    startedAt,
    providerLabel = '',
    model = '',
    title = 'Drafting your next block…',
    note = 'You can leave this page — generation continues on the server, and the draft will wait here for your review.',
  }: Props = $props();

  let now = $state(Date.now());
  let startedAtMs = $derived(startedAt ? new Date(startedAt).getTime() : 0);

  $effect(() => {
    now = Date.now();
    const interval = setInterval(() => {
      now = Date.now();
    }, 1000);
    return () => clearInterval(interval);
  });
</script>

<div class="generating-state" aria-busy="true">
  <div class="heading">
    <span class="spinner" aria-hidden="true"></span>
    <!-- status announces once; the ticking timer sits outside it so it isn't re-read every second -->
    <h2 class="title"><span role="status">{title}</span></h2>
    {#if startedAt}
      <!-- hidden from screen readers: inside a live region it would be read out every second -->
      <span class="elapsed mono" title="elapsed" aria-hidden="true">· {formatElapsed(now - startedAtMs)}</span>
    {:else}
      <Skeleton shape="line" h="11px" w="36px" />
    {/if}
  </div>
  {#if startedAt}
    <div class="meta">{providerLabel} · {model}</div>
  {:else}
    <div class="meta"><Skeleton shape="line" h="11px" w="180px" /></div>
  {/if}

  <p class="reassurance">{note}</p>
</div>

<style>
  .generating-state {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .heading {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .heading .spinner {
    align-self: center;
  }
  .spinner {
    width: 16px;
    height: 16px;
    border-radius: 99px;
    border: 2px solid var(--blue-line);
    border-top-color: var(--blue);
    animation: spin 0.9s linear infinite;
    flex: none;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation-duration: 3s;
    }
  }
  .title {
    font-size: 16px;
    font-weight: 600;
    margin: 0;
    color: var(--ink);
  }
  .meta {
    min-height: 1lh; /* the loading shimmer keeps the text line's height */
    font-size: 13px;
    color: var(--muted);
  }
  .elapsed {
    font-size: 13px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .mono {
    font-family: var(--font-mono, monospace);
  }
  .reassurance {
    max-width: 65ch;
    margin: 4px 0 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--muted);
  }
</style>
