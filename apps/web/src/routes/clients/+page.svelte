<script lang="ts">
  import { untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { api } from "$lib/api";
  import { planChatModeOf } from "$lib/api/auth";
  import { newProgramHref } from "$lib/planRoutes";
  import { roleEntries } from "$lib/roleGates";
  import { reasonText } from "$lib/api/errors";
  import type { RosterPageDto, RosterQuery, RosterRowDto } from "$lib/api/types";
  import { listUrlState } from "$lib/list/urlState.svelte";
  import { daysBetween, localToday, shortDay } from "$lib/dates";
  import StatusPill from "$lib/components/StatusPill.svelte";
  import Avatar from "$lib/ui/Avatar.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Counter from "$lib/ui/Counter.svelte";
  import EmptyState from "$lib/ui/EmptyState.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import ListToolbar from "$lib/ui/ListToolbar.svelte";
  import Note from "$lib/ui/Note.svelte";
  import PageHead from "$lib/ui/PageHead.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import Pager from "$lib/ui/Pager.svelte";
  import Skeleton from "$lib/ui/Skeleton.svelte";
  import SelectPrefixed from "$lib/ui/SelectPrefixed.svelte";
  import Tooltip from "$lib/ui/Tooltip.svelte";
  import { ROSTER_SORTS, ROSTER_STATUSES, cardioUnitLabel, type RosterStatus } from "@pt/shared";

  /** Plan chat only: "Write one" opens a blank hand-built draft in the plan chat. */
  const planMode = $derived(planChatModeOf(page.data.session));
  /** A team assistant: no Add member, no Write one. */
  const roles = $derived(roleEntries(page.data.session));
  const DAY = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const STATUS_LABEL: Record<RosterStatus, string> = { all: "All", active: "Active", paused: "Paused", archived: "Archived" };
  const SORT_LABEL = { name: "Name", last: "Last trained", recent: "Recently added" } as const;
  const SORTS = ROSTER_SORTS.map((s) => ({ value: s, label: SORT_LABEL[s] }));
  /** Days without a session before "last trained" turns amber. */
  const STALE_DAYS = 7;
  const today = localToday();

  const list = listUrlState({ status: ROSTER_STATUSES, sort: ROSTER_SORTS });

  let data = $state<RosterPageDto | null>(null);
  let loading = $state(false);
  let loadError = $state<string | null>(null);
  /** Unsearched counts, so the head line describes the whole roster while a search narrows the list. */
  let roster = $state<RosterPageDto["counts"] | null>(null);
  let seq = 0;

  const query = $derived<RosterQuery>({
    q: list.q.trim() || undefined,
    status: list.params.status,
    sort: list.params.sort,
    page: list.page,
    limit: list.limit,
  });

  async function load(q: RosterQuery) {
    const id = ++seq;
    loading = true;
    loadError = null;
    try {
      const res = await api.roster(q);
      if (id !== seq) return;
      data = res;
      if (!q.q) roster = res.counts;
      // A page past the end came back clamped — make the URL say so.
      if (q.page !== undefined && res.page !== q.page) list.setPage(res.page);
    } catch (err) {
      if (id === seq) loadError = reasonText(err);
    } finally {
      if (id === seq) loading = false;
    }
  }

  // Refetch whenever the URL state changes. The previous page stays on screen, dimmed.
  $effect(() => {
    const q = query;
    untrack(() => load(q));
  });

  const sub = $derived.by(() => {
    if (!roster) return "…";
    // `all` leaves archived members out; they get their own tab and a note here.
    const archived = roster.archived ? ` · ${roster.archived} archived` : "";
    if (roster.all === 0) return roster.archived ? `Nobody on the roster${archived}` : "No members yet";
    if (roster.active === roster.all) return `${roster.all} on the roster${archived}`;
    return `${roster.active} active · ${roster.all} on the roster${archived}`;
  });
  const emptyRoster = $derived(data !== null && !list.filtering && data.counts.all === 0 && data.counts.archived === 0);
  const resultCount = $derived(
    data && list.q.trim() ? `${data.total} ${data.total === 1 ? "match" : "matches"}` : undefined
  );

  function schedule(c: RosterRowDto): { lifts: number | null; days: string; cardio: string | null } {
    return {
      lifts: c.sessionsPerWeek,
      days: [...c.trainingDays].sort((a, b) => a - b).map((d) => DAY[d]).join(" "),
      cardio: c.cardioTarget ? `+ ${c.cardioTarget.value} ${cardioUnitLabel(c.cardioTarget.unit)} cardio` : null,
    };
  }

  function lastTrained(day: string | null): { text: string; title: string; tone: "none" | "stale" | "recent" } {
    if (!day) return { text: "Never", title: "No session logged", tone: "none" };
    const d = daysBetween(day, today);
    const text = d <= 0 ? "Today" : d === 1 ? "Yesterday" : d < 30 ? `${d} days ago` : shortDay(day, today);
    return { text, title: shortDay(day, today), tone: d > STALE_DAYS ? "stale" : "recent" };
  }

  const openRow = (e: MouseEvent, id: string) => {
    if (!(e.target as HTMLElement).closest("a, button")) goto(`/clients/${id}`);
  };
</script>

<svelte:head><title>Members · Program Tracker</title></svelte:head>
<PageHead title="Members" {sub} subLoading={!roster && !loadError}>
  {#snippet actions()}
    {#if roles.members}
      <Button href="/clients/new">
        {#snippet icon()}<Icon name="plus" />{/snippet}
        Add member
      </Button>
    {/if}
  {/snippet}
</PageHead>

{#if data === null && loadError}
  <Note tone="bad">
    Couldn't load members — {loadError}.
    <Button small onclick={() => load(query)}>Try again</Button>
  </Note>
{:else if data === null}
  <!-- Real toolbar, filters and column heads; only the counts and rows shimmer. -->
  <ListToolbar bind:value={list.search} label="Search members" placeholder="Search by name or email" />
  <section class="panel roster-box" aria-label="Members" aria-busy="true">
    <span class="sr-only" role="status">Loading members…</span>
    <div class="panel-head box-head" inert>
      <div class="states x-scroll">
        {#each ROSTER_STATUSES as s (s)}
          <button type="button" class="state" class:on={list.params.status === s}>
            {STATUS_LABEL[s]}<Skeleton shape="round" h="18px" w="24px" />
          </button>
        {/each}
      </div>
      <div class="sort"><SelectPrefixed prefix="Sort" options={SORTS} value={list.params.sort} disabled /></div>
    </div>
    <div class="rows" aria-hidden="true">
      <table class="sheet roster">
        <thead>
          <tr>
            <th>Member</th>
            <th>Program</th>
            <th>Last trained</th>
            <th>Schedule</th>
            <th class="att-h"><Icon name="bell" /></th>
          </tr>
        </thead>
        <tbody>
          {#each ["34%", "46%", "28%", "40%"] as w, i (i)}
            <tr class="row">
              <td class="who-cell">
                <div class="who">
                  <Skeleton shape="round" w="28px" h="28px" />
                  <div class="who-text sk-who">
                    <Skeleton shape="line" h="12px" w="110px" />
                    <Skeleton shape="line" h="9px" w="min(240px, 100%)" />
                  </div>
                </div>
              </td>
              <td class="prog-cell"><Skeleton shape="line" h="12px" w="70%" /><div class="track"></div></td>
              <td class="last"><Skeleton shape="line" h="12px" w="64px" /></td>
              <td class="sched"><Skeleton shape="line" h="12px" w={w} /></td>
              <td class="att"></td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
{:else if emptyRoster}
  <section class="panel">
    <EmptyState>
      No members yet — add your first one to start their profile.
      {#snippet actions()}
        {#if roles.members}
          <Button variant="primary" href="/clients/new">
            {#snippet icon()}<Icon name="plus" />{/snippet}
            Add your first member
          </Button>
        {/if}
      {/snippet}
    </EmptyState>
  </section>
{:else}
  <ListToolbar bind:value={list.search} label="Search members" placeholder="Search by name or email" count={resultCount} />

  {#if loadError}
    <Note tone="bad">
      Couldn't load this page — {loadError}.
      <Button small onclick={() => load(query)}>Try again</Button>
    </Note>
  {/if}

  <section class="panel roster-box" aria-label="Members" aria-busy={loading}>
    <div class="panel-head box-head">
      <div class="states x-scroll" role="group" aria-label="Status">
        {#each ROSTER_STATUSES as s (s)}
          <button
            type="button"
            class="state"
            class:on={list.params.status === s}
            aria-pressed={list.params.status === s}
            onclick={() => list.set({ status: s })}
          >
            {STATUS_LABEL[s]}<Counter value={data.counts[s]} />
          </button>
        {/each}
      </div>
      <div class="sort"><SelectPrefixed prefix="Sort" options={SORTS} value={list.params.sort} onchange={(v) => list.set({ sort: v })} /></div>
    </div>

    {#if data.items.length === 0}
      <EmptyState>
        {#if list.q.trim()}
          No {list.params.status === "all" ? "" : `${list.params.status} `}member matches “{list.q.trim()}”.
        {:else}
          {list.params.status === "all" ? "Nobody on the roster. Archived members are under the Archived tab." : `No ${list.params.status} members.`}
        {/if}
        {#snippet actions()}<Button onclick={() => list.clear(["sort"])}>Clear filters</Button>{/snippet}
      </EmptyState>
    {:else}
      <div class="rows x-scroll" class:stale={loading}>
        <table class="sheet roster">
          <thead>
            <tr>
              <th>Member</th>
              <th>Program</th>
              <th>Last trained</th>
              <th>Schedule</th>
              <th class="att-h"><span class="sr-only">Needs review</span><Icon name="bell" /></th>
            </tr>
          </thead>
          <tbody>
            {#each data.items as c (c.id)}
              {@const last = lastTrained(c.lastSessionAt)}
              {@const s = schedule(c)}
              <tr class="row" class:dim={c.status !== "active"} title={c.goals ?? undefined} onclick={(e) => openRow(e, c.id)}>
                <td class="who-cell">
                  <div class="who">
                    <Avatar name={c.name} />
                    <div class="who-text">
                      <div class="who-line">
                        <a class="name" href={`/clients/${c.id}`}>{c.name}</a>
                        {#if c.status !== "active"}<StatusPill status={c.status} />{/if}
                        {#if c.limitations}
                          <span class="lim-flag">
                            <Tooltip text={`Limitations: ${c.limitations}`}>
                              {#snippet children()}
                                <button type="button" class="lim">
                                  <Icon name="flag" /><span class="sr-only">Limitations: {c.limitations}</span>
                                </button>
                              {/snippet}
                            </Tooltip>
                          </span>
                        {/if}
                      </div>
                      {#if c.goals || c.email}
                        <div class="meta">{[c.email, c.goals].filter(Boolean).join(" · ")}</div>
                      {/if}
                      {#if c.limitations}
                        <div class="lim-line"><Icon name="flag" /><span>{c.limitations}</span></div>
                      {/if}
                    </div>
                  </div>
                </td>
                <td class="prog-cell">
                  {#if c.program}
                    {@const over = c.program.weeks > 0 && c.program.week > c.program.weeks}
                    <div class="prog" class:over>
                      <span class="prog-name" title={c.program.name}>{c.program.name}</span>
                      {#if c.program.weeks > 0}
                        <span class="wk">wk {c.program.week}/{c.program.weeks}{over ? " · ended" : ""}</span>
                      {:else}
                        <span class="wk">wk {c.program.week}</span>
                      {/if}
                    </div>
                    {#if c.program.weeks > 0}
                      <div class="track" aria-hidden="true">
                        <span style:width="{Math.min(100, (c.program.week / c.program.weeks) * 100)}%"></span>
                      </div>
                    {/if}
                    {#if c.program.goalName}
                      <div class="goal"><Pill><span class="sr-only">Training goal: </span>{c.program.goalName}</Pill></div>
                    {/if}
                  {:else}
                    <span class="faint">No program</span>
                    {#if c.status === "active" && roles.programs}<a class="write" href={newProgramHref(planMode, c.id)}>Write one</a>{/if}
                  {/if}
                </td>
                <td class="last {last.tone}"><span class="m-label">Last trained</span><span title={last.title}>{last.text}</span></td>
                <td class="sched">
                  <span class="m-label">Schedule</span>
                  <div class="sched-val">
                    {#if s.lifts}
                      <div><span class="num">{s.lifts}×</span>{#if s.days}<span class="days">{s.days}</span>{/if}</div>
                    {:else}
                      <div class="faint">Not set</div>
                    {/if}
                    {#if s.cardio}<div class="cardio">{s.cardio}</div>{/if}
                  </div>
                </td>
                <td class="att">
                  {#if c.attention > 0}
                    <a class="pill warn" href={`/clients/${c.id}`} title="{c.attention} {c.attention === 1 ? 'signal needs' : 'signals need'} review">
                      {c.attention}<span class="sr-only"> {c.attention === 1 ? "signal needs" : "signals need"} review</span>
                    </a>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <Pager
        page={data.page}
        limit={data.limit}
        total={data.total}
        noun="Members"
        onpage={(p) => list.setPage(p)}
        onlimit={(l) => list.setLimit(l)}
      />
    {/if}
  </section>
{/if}

<style>
  /* Primer Box header: status states left, sort right (GitHub's issue-list head). */
  .box-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; padding-block: 6px; }
  .states { display: flex; flex-wrap: wrap; gap: 2px; margin-right: auto; }
  .state {
    display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border: 0; border-radius: 6px;
    background: none; font: 400 14px var(--font-ui); color: var(--muted); cursor: pointer;
  }
  .state:hover { color: var(--ink); background: var(--well-2); }
  .state.on { color: var(--ink); font-weight: 600; }
  .sort { flex: none; width: 200px; }
  /* Phone: one row. States scroll sideways (the shared edge fade), Sort stays
     pinned right; 3px padding keeps focus rings unclipped. */
  @media (max-width: 720px) {
    .box-head { flex-wrap: nowrap; gap: 8px; }
    .states { flex: 1 1 auto; min-width: 0; flex-wrap: nowrap; overflow-x: auto; margin: -3px 0 -3px -3px; padding: 3px; }
    .state { flex: none; }
    .sort { width: 156px; }
  }

  /* Relative: the sr-only spans inside the table must clip to this scroller, not push the page sideways. */
  .rows { position: relative; overflow-x: auto; transition: opacity 120ms ease-out; }
  .rows.stale { opacity: 0.55; pointer-events: none; }

  .roster th:first-child, .roster td:first-child { padding-left: 16px; }
  .roster th:last-child, .roster td:last-child { padding-right: 16px; }
  .row { cursor: pointer; }
  .row.dim .name, .row.dim .prog-name { color: var(--muted); }

  .who { display: flex; align-items: flex-start; gap: 10px; min-width: 0; }
  .who :global(.avatar) { width: 28px; height: 28px; font-size: 11px; flex: none; margin-top: 1px; }
  .who-text { min-width: 0; }
  .who-line { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  .name { font-weight: 600; color: var(--ink); text-underline-offset: 3px; }
  .name:hover { color: var(--blue); text-decoration: underline; }
  .meta {
    font-size: 12px; color: var(--muted); max-width: 340px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .lim-flag { display: inline-flex; }
  .lim {
    display: inline-flex; padding: 2px; margin: -2px; border: 0; border-radius: 4px;
    background: none; color: var(--warn); cursor: help;
  }
  .lim:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
  .lim :global(svg) { width: 13px; height: 13px; }
  /* Card layout (phones): the limitation is read, not hovered — at most two lines under the name. */
  .lim-line { display: none; }

  .prog-cell { min-width: 180px; }
  .prog { display: flex; align-items: baseline; gap: 8px; }
  .prog-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }
  .wk { font: 500 12px var(--font-mono); font-variant-numeric: tabular-nums; color: var(--muted); white-space: nowrap; }
  .prog.over .wk { color: var(--warn); }
  .track { height: 4px; margin-top: 6px; max-width: 160px; border-radius: 99px; background: var(--well-2); overflow: hidden; }
  .track span { display: block; height: 100%; border-radius: 99px; background: var(--blue); }
  .prog.over + .track span { background: var(--warn); }
  .goal { margin-top: 6px; }
  .write { margin-left: 8px; font-size: 13px; }

  .last { white-space: nowrap; }
  .last.none { color: var(--faint); }
  .last.stale { color: var(--warn); }

  .sched { white-space: nowrap; }
  .num { font: 600 12px var(--font-mono); font-variant-numeric: tabular-nums; margin-right: 6px; }
  .days, .cardio { color: var(--muted); font-size: 13px; }
  .faint { color: var(--faint); font-size: 13px; }

  .att-h, .att { width: 1%; text-align: right; }
  .att-h :global(svg) { width: 14px; height: 14px; vertical-align: -2px; }
  .att .pill { text-decoration: none; }
  .att .pill:hover { text-decoration: underline; }

  .m-label { display: none; }

  /* Stacked cards where the five columns stop fitting beside the sidebar. */
  @container main (max-width: 700px) {
    .roster thead { display: none; }
    .roster, .roster tbody, .roster tr { display: block; width: 100%; }
    .roster tr {
      display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px;
      padding: 12px 16px; border-bottom: 1px solid var(--line-soft);
    }
    .roster tr:last-child { border-bottom: none; }
    /* Cells are separate grid items here, so tint the card, not each cell. */
    .roster tbody tr:hover { background: var(--well); }
    .roster tbody tr:hover td { background: none; }
    .roster td, .roster td:first-child, .roster td:last-child { padding: 0; border: none; min-width: 0; }
    .who-cell { grid-column: 1; grid-row: 1; }
    .att { grid-column: 2; grid-row: 1; }
    .prog-cell { grid-column: 1 / -1; padding-left: 38px !important; }
    .last, .sched { grid-column: 1 / -1; padding-left: 38px !important; display: flex; gap: 8px; align-items: baseline; white-space: normal; }
    .sched-val { display: flex; flex-wrap: wrap; gap: 0 10px; }
    .m-label { display: inline; width: 88px; flex: none; color: var(--muted); font-size: 12px; }
    .meta { max-width: none; }
    .track { max-width: none; }
    .lim-flag { display: none; }
    .lim-line {
      display: flex; align-items: baseline; gap: 5px; margin-top: 2px;
      font-size: 12px; color: var(--warn); min-width: 0;
    }
    .lim-line :global(svg) { width: 12px; height: 12px; flex: none; align-self: center; }
    .lim-line span { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; min-width: 0; }
  }
  .sk-who { display: grid; gap: 10px; padding: 4px 0 5px; flex: 1; }
</style>
