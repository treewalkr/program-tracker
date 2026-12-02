<script lang="ts">
  import { localDateOf, planThreadState, type PlanThreadKind } from "@pt/shared";
  import type { PlanThreadDto, ProgramDto } from "$lib/api/types";
  import { archivedLine, sortPrograms } from "$lib/plan/programs";
  import { units, unitsLabel } from "$lib/units.svelte";
  import InputSearch from "$lib/ui/InputSearch.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Skeleton from "$lib/ui/Skeleton.svelte";
  import ConfirmButton from "$lib/ui/ConfirmButton.svelte";
  import Button from "$lib/ui/Button.svelte";

  /**
   * The plan chat's thread column: one row per member (their conversation), "Needs a plan" first,
   * then members on a live block. Each row says where the member stands ("Strength II · week 3 of
   * 6", "Draft v2 · not approved") with a dot for writing, draft and live. New chat clears the open
   * member's conversation after a confirm (one thread per member, shared with Draft chat).
   */
  interface Props {
    /** null while loading. */
    threads: PlanThreadDto[] | null;
    error?: string | null;
    /** Read the list again after `error`. */
    onretry?: () => void;
    /** The open member. */
    activeId?: string | null;
    /** Clears the open member's chat; absent or `canClear` false = New chat is off. */
    onnew?: () => void;
    canClear?: boolean;
    /** A drawer's close button (below 1280px). */
    onclose?: () => void;
    /** A row was picked (the drawer closes). */
    onpick?: () => void;
    /** The open member's programs: their archived ones list under their row. */
    programs?: { clientId: string; list: ProgramDto[] } | null;
    /** Open one of the open member's programs in the panel; absent = the row's link navigates. */
    onprogram?: (programId: string) => void;
    /** The open member's conversation text, so Search finds their thread by what was said. */
    said?: { clientId: string; text: string } | null;
    now?: number;
  }

  let { threads, error = null, onretry, activeId = null, onnew, canClear = false, onclose, onpick, programs = null, onprogram, said = null, now = Date.now() }: Props = $props();

  let query = $state("");
  const q = $derived(query.trim().toLowerCase());
  const today = $derived(localDateOf(now));
  /** The open member's archived programs, newest first. */
  const archived = $derived(programs ? sortPrograms(programs.list.filter((p) => p.status === "archived")).map((p) => ({ p, line: archivedLine(p, today) })) : []);
  const hit = (...texts: (string | null | undefined)[]) => !q || texts.some((t) => t?.toLowerCase().includes(q));
  const all = $derived((threads ?? []).map((t) => ({ t, s: planThreadState(t, now) })));
  /** Search: a member by name, status line, program name, or (the open member) what was said or an archived program's name. */
  const rows = $derived(
    all.filter(
      (r) =>
        hit(r.t.client.name, r.s.detail, r.t.program?.name) ||
        (said?.clientId === r.t.client.id && hit(said.text)) ||
        (programs?.clientId === r.t.client.id && archived.some((a) => hit(a.p.name))),
    ),
  );
  const shownArchived = $derived(archived.filter((a) => hit(a.p.name, a.line) || all.some((r) => r.t.client.id === programs?.clientId && hit(r.t.client.name))));
  const needs = $derived(rows.filter((r) => r.s.needsPlan));
  const live = $derived(rows.filter((r) => !r.s.needsPlan));
  const initials = (name: string) =>
    name
      .split(/\s+/)
      .map((p) => p[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
  const DOT: Partial<Record<PlanThreadKind, string>> = { writing: "writing", draft: "draft", live: "live" };
</script>

{#snippet row(r: (typeof rows)[number])}
  <a
    class="thread-row"
    class:on={r.t.client.id === activeId}
    href={`/plan/${r.t.client.id}`}
    aria-current={r.t.client.id === activeId ? "page" : undefined}
    onclick={() => onpick?.()}
  >
    <span class="av" aria-hidden="true">{initials(r.t.client.name)}</span>
    <span class="who">{r.t.client.name}</span>
    <span class="st">
      {#if DOT[r.s.kind]}<span class="dot {DOT[r.s.kind]}" title={r.s.label}></span><span class="sr">{r.s.label}</span>{/if}
    </span>
    <span class="what">{r.s.detail}</span>
  </a>
{/snippet}

{#snippet archivedRows(clientId: string, name: string)}
  {#if programs?.clientId === clientId}
    {#each shownArchived as a (a.p.id)}
      <a
        class="thread-row prog-row"
        href={`/plan/${clientId}?program=${a.p.id}`}
        title="Archived program"
        onclick={(e) => {
          if (!onprogram) return onpick?.();
          e.preventDefault();
          onpick?.();
          onprogram(a.p.id);
        }}
      >
        <span class="av" aria-hidden="true"><Icon name="layers" /></span>
        <span class="who">{name.split(/\s+/)[0]} · {a.p.name}</span>
        <span class="st"></span>
        <span class="what">{a.line}</span>
      </a>
    {/each}
  {/if}
{/snippet}

<aside class="side" aria-label="Plan chats">
  <div class="side-top">
    <b>Plan</b>
    <span class="grow"></span>
    {#if onclose}
      <button type="button" class="icon-btn" aria-label="Close chats" onclick={onclose}><Icon name="x" /></button>
    {/if}
  </div>
  <div class="new">
    <ConfirmButton label="New chat" confirmLabel="Clear this chat?" variant="default" armedVariant="danger" disabled={!onnew || !canClear} onconfirm={() => onnew?.()}>
      {#snippet icon()}<Icon name="pencil" />{/snippet}
    </ConfirmButton>
  </div>

  {#if threads?.length}
    <div class="search">
      <InputSearch label="Search chats" bind:value={query} count={q ? `${rows.length} of ${all.length}` : undefined} />
    </div>
  {/if}

  <nav class="side-list" aria-label="Members">
    {#if error}
      <div class="err" role="alert">
        <p>Couldn't load the members. {error}</p>
        {#if onretry}<Button small onclick={onretry}>Retry</Button>{/if}
      </div>
    {:else if threads === null}
      <div class="side-label">Needs a plan</div>
      {#each [0, 1, 2, 3] as i (i)}
        <div class="sk-row" aria-hidden="true"><Skeleton h="28px" w="28px" /><Skeleton shape="line" h="12px" w="70%" /></div>
      {/each}
    {:else if all.length === 0}
      <p class="empty">No members yet. <a href="/clients/new">Add a member</a> to plan for them.</p>
    {:else if rows.length === 0}
      <p class="empty" role="status">No chats match “{query.trim()}”.</p>
    {:else}
      {#if needs.length}
        <div class="side-label">Needs a plan</div>
        {#each needs as r (r.t.client.id)}{@render row(r)}{@render archivedRows(r.t.client.id, r.t.client.name)}{/each}
      {/if}
      {#if live.length}
        <div class="side-label">On a live block</div>
        {#each live as r (r.t.client.id)}{@render row(r)}{@render archivedRows(r.t.client.id, r.t.client.name)}{/each}
      {/if}
    {/if}
  </nav>

  <div class="side-foot">
    {#if threads}
      <span class="dot live" aria-hidden="true"></span>
      <span>{threads.length} {threads.length === 1 ? "member" : "members"} · {all.filter((r) => r.s.needsPlan).length} need a plan</span>
    {/if}
    <a class="units" href="/settings/units" aria-label={`Units: ${unitsLabel(units)}. Change in Settings`}>Units <span class="u-now">{unitsLabel(units)}</span></a>
  </div>
</aside>

<style>
  .side {
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
    background: var(--well);
    border-right: 1px solid var(--line-soft);
  }
  .side-top {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 14px 14px 10px 18px;
    min-height: 56px;
  }
  .side-top b {
    font: 600 14px/1 var(--font-ui);
  }
  .grow {
    flex: 1;
  }
  .icon-btn {
    appearance: none;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: 6px;
    background: none;
    display: grid;
    place-items: center;
    color: var(--muted);
    cursor: pointer;
  }
  .icon-btn:hover {
    background: var(--well-2);
    color: var(--ink);
  }
  .new {
    padding: 0 10px 8px;
    display: grid;
  }
  .search {
    padding: 0 10px 4px;
  }
  .prog-row .av {
    background: none;
    border: 1px solid var(--line);
  }
  .prog-row .av :global(svg) {
    width: 13px;
    height: 13px;
  }
  .prog-row .who {
    font-weight: 500;
  }
  /* As the mock: a full-width button with a pencil, framed on the page colour; disabled, the whole button fades. */
  .new :global(.btn) {
    justify-content: flex-start;
    width: 100%;
    background: var(--bg);
  }
  .new :global(.btn:hover:not(:disabled)) {
    border-color: var(--line-strong);
  }
  /* Off, it drops the page-colour fill: a white box with grey text would read as an empty text field. */
  .new :global(.btn:disabled) {
    background: transparent;
    box-shadow: none;
  }
  .side-list {
    flex: 1;
    overflow: auto;
    overscroll-behavior: contain;
    padding: 6px 10px 12px;
  }
  .side-label {
    font: 600 12px/1 var(--font-ui);
    color: var(--muted);
    padding: 14px 8px 6px;
  }
  .thread-row {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr) auto;
    align-items: center;
    gap: 0 10px;
    padding: 7px 8px;
    border-radius: 6px;
    color: var(--ink);
    text-decoration: none;
  }
  .thread-row:hover {
    background: var(--well-2);
    text-decoration: none;
  }
  .thread-row.on {
    background: var(--active);
  }
  .thread-row:focus-visible,
  .icon-btn:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }
  .av {
    grid-row: span 2;
    width: 28px;
    height: 28px;
    border-radius: 99px;
    background: var(--avatar-bg);
    display: grid;
    place-items: center;
    font: 600 11px/1 var(--font-ui);
    color: var(--muted);
  }
  .who {
    font: 600 13px/1.3 var(--font-ui);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .st {
    grid-row: span 2;
    display: grid;
    place-items: center;
  }
  .what {
    grid-column: 2;
    font: 400 12px/1.35 var(--font-ui);
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 99px;
    background: var(--line);
  }
  .dot.draft {
    background: var(--warn);
  }
  .dot.live {
    background: var(--done-3);
  }
  .dot.writing {
    background: var(--blue);
    animation: pulse 1s ease-in-out infinite alternate;
  }
  @keyframes pulse {
    from {
      opacity: 0.35;
    }
    to {
      opacity: 1;
    }
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .sk-row {
    display: grid;
    grid-template-columns: 28px 1fr;
    gap: 10px;
    align-items: center;
    padding: 7px 8px;
  }
  .err,
  .empty {
    margin: 12px 8px;
    font-size: 13px;
    color: var(--muted);
  }
  .err {
    display: grid;
    justify-items: start;
    gap: 8px;
  }
  .err p {
    margin: 0;
    color: var(--bad);
  }
  .side-foot {
    border-top: 1px solid var(--line-soft);
    padding: 12px 18px;
    padding-bottom: max(12px, env(safe-area-inset-bottom));
    font-size: 12px;
    color: var(--muted);
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .units {
    margin-left: auto;
    flex: none;
    color: var(--muted);
  }
  .u-now {
    color: var(--faint);
    font-variant-numeric: tabular-nums;
  }
  .units:hover {
    color: var(--blue);
  }
  @media (max-width: 720px), (pointer: coarse) {
    .thread-row {
      min-height: 44px;
    }
    .icon-btn {
      width: 44px;
      height: 44px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .dot.writing {
      animation: none;
      box-shadow: 0 0 0 3px var(--pulse-now-bg);
    }
  }
</style>
