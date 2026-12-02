<script lang="ts" module>
  import type { ProgramDto as Program } from "$lib/api/types";

  /** The hand draft as its chat card shows it (the canvas reports it as the trainer edits). */
  export interface HandCardDraft {
    clientId: string;
    name: string;
    weeks: number;
    sessions: number;
    /** Per week: every session has its main exercise (or is cardio). */
    ready: boolean[];
    /** Still in Paste notes: nothing built yet. */
    pasting: boolean;
  }
  /** What became of the draft a blank or paste card offered. */
  export type HandOutcome = { saved: Program } | { discarded: true };
</script>

<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { page } from "$app/state";
  import { COPY_LOAD_STEP_PERCENT, EXAMPLE_LEVELS } from "@pt/shared";
  import { api } from "$lib/api";
  import type { ClientDto, PeriodizationSchemeDto, ProgramDto, ProgramExampleDto } from "$lib/api/types";
  import { loadPlanStarts } from "$lib/pageLoads";
  import { filterExamples, memberPlacement, toReuseInput } from "$lib/examples";
  import type { ExampleMark } from "$lib/programEditing";
  import { planIndexes } from "$lib/draftReview";
  import { dayShort } from "$lib/plan/draftCanvas";
  import { blankName, copyBlockInput, examplesFor, lastBlock, nextBlockName, schemeChoices, type SchemeChoice } from "$lib/plan/handDraft";
  import type { HandStart } from "$lib/plan/brief";
  import Button from "$lib/ui/Button.svelte";
  import ConfirmButton from "$lib/ui/ConfirmButton.svelte";
  import InputSearch from "$lib/ui/InputSearch.svelte";
  import SelectCombobox from "$lib/ui/SelectCombobox.svelte";
  import SelectPrefixed from "$lib/ui/SelectPrefixed.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import Skeleton from "$lib/ui/Skeleton.svelte";
  import SchemeShape from "$lib/components/SchemeShape.svelte";
  import SchemeScore from "$lib/components/SchemeScore.svelte";
  import DraftCardFace from "./DraftCardFace.svelte";
  import ExampleForm from "./ExampleForm.svelte";

  /**
   * The chat's reply to a hand-built start, as the mock's turn cards:
   *
   * - blank / paste: the draft as the mock's draft card (its name, "4 weeks · 3 sessions", a cell
   *   per week, Open →), then "Saved as ‘X’ · Open program" once saved, or Discarded;
   * - copy: the last block, copied into a new draft program (`createProgram`) that opens in the
   *   program panel;
   * - example: the examples that fit the member (goal, level, days), each copied as a draft on
   *   this member's days, or for another member; search and filter the library, edit or remove one;
   * - scheme: every scheme to start from, the member's fit first, each week a cell; "Use this"
   *   opens a blank draft on it; a preset can be hidden, one of yours deleted.
   */
  interface Props {
    start: HandStart;
    clientId: string;
    /** The member's first name. */
    member: string;
    client: ClientDto | null;
    programs: ProgramDto[];
    /** The hand draft is open beside the chat now. */
    open: boolean;
    /** Blank / paste: the hand draft as it stands (null until the canvas has opened it). */
    draft?: HandCardDraft | null;
    /** Blank / paste: saved or thrown away since this card was posted. */
    outcome?: HandOutcome | null;
    /** Open the hand draft: blank (optionally on a scheme) or Paste notes. */
    onopen: (start: "blank" | "paste", scheme?: string) => void;
    /** Another start from here ("From an example" when there's no block to copy). */
    onstart: (start: HandStart) => void;
    /** A draft program was made (a copy or an example): it opens in the program panel. */
    onprogram: (program: ProgramDto) => void;
    /** An exercise's movement pattern (the catalogue): an example copy spaces upper and lower days. */
    patternOf?: (exerciseId: string) => string | null | undefined;
  }

  let { start, clientId, member, client, programs, open, draft = null, outcome = null, onopen, onstart, onprogram, patternOf }: Props = $props();

  /* ---------------- examples and schemes, read when the card shows ---------------- */

  let examples = $state<ProgramExampleDto[] | null>(null);
  let schemes = $state<PeriodizationSchemeDto[]>([]);
  let hidden = $state<string[]>([]);
  let loadError = $state<string | null>(null);

  async function load() {
    loadError = null;
    try {
      const res = await loadPlanStarts(api);
      examples = res.examples;
      schemes = res.schemes;
      hidden = res.hiddenPresets;
    } catch (err) {
      loadError = (err as Error).message || "Couldn't load them";
    }
  }
  onMount(() => {
    if (start === "example" || start === "scheme") void load();
  });

  /* ---------------- copy, examples: a draft program ---------------- */

  const block = $derived(start === "copy" ? lastBlock(programs) : null);
  let busy = $state<string | null>(null);
  let made = $state<Record<string, ProgramDto>>({});
  let error = $state<string | null>(null);

  async function copy(key: string, input: Parameters<typeof api.createProgram>[0]) {
    if (busy) return;
    busy = key;
    error = null;
    try {
      const p = await api.createProgram(input);
      made[key] = p;
      onprogram(p);
    } catch (err) {
      error = (err as Error).message || "Couldn't copy it";
    } finally {
      busy = null;
    }
  }

  /** Sessions land on a member's own days (the placement rules), not the example member's. */
  const daysOf = (c: Parameters<typeof memberPlacement>[0]) => memberPlacement(c, patternOf);

  const fits = $derived(examples ? examplesFor(examples, client) : null);
  let showAll = $state(false);
  const exampleRows = $derived(fits ? [...fits.fit.map((e, i) => ({ e, closest: i === 0 })), ...(showAll || !fits.fit.length ? fits.rest.map((e) => ({ e, closest: false })) : [])] : []);
  const LEVEL: Record<ProgramExampleDto["level"], string> = { beginner: "beginner", intermediate: "intermediate", advanced: "advanced" };
  const exampleMeta = (e: ProgramExampleDto) =>
    `${e.program.weeks.length} wk · ${e.goal}, ${LEVEL[e.level]}, ${e.daysPerWeek} days`;

  // Search and filter: the whole library, by text (name, goal, note), level and days.
  let query = $state("");
  let level = $state<"" | ProgramExampleDto["level"]>("");
  let fdays = $state<"" | number>("");
  const filtering = $derived(query.trim() !== "" || level !== "" || fdays !== "");
  const LEVELS = [{ value: "", label: "Any level" }, ...EXAMPLE_LEVELS.map((l) => ({ value: l, label: l.charAt(0).toUpperCase() + l.slice(1) }))];
  const DAYS = [{ value: "", label: "Any days" }, ...[1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: String(d), label: `${d} ${d === 1 ? "day" : "days"}` }))];
  const rows = $derived(
    filtering && examples ? filterExamples(examples, { query, level, days: fdays }).map((e) => ({ e, closest: fits?.fit[0]?.id === e.id })) : exampleRows,
  );

  // Edit or remove an example, here as on the examples page.
  let editing = $state<string | null>(null);
  let exBusy = $state(false);
  let exError = $state<string | null>(null);
  async function saveExample(e: ProgramExampleDto, m: ExampleMark) {
    exBusy = true;
    exError = null;
    try {
      const next = await api.updateExample(e.id, { goal: m.goal.trim(), level: m.level, note: m.note.trim() || null });
      examples = examples?.map((x) => (x.id === e.id ? { ...x, ...next, program: x.program } : x)) ?? null;
      editing = null;
      await tick();
      document.getElementById(`ex-${e.id}`)?.querySelector<HTMLElement>("[data-act='edit']")?.focus();
    } catch (err) {
      exError = (err as Error).message || "Couldn't save the example";
    } finally {
      exBusy = false;
    }
  }
  // A removed row takes its buttons with it: focus goes to the card's heading, never the page.
  let heading = $state<HTMLElement | null>(null);
  async function refocus() {
    await tick();
    heading?.focus();
  }

  async function removeExample(e: ProgramExampleDto) {
    error = null;
    try {
      await api.deleteExample(e.id);
      examples = examples?.filter((x) => x.id !== e.id) ?? null;
      await refocus();
    } catch (err) {
      error = (err as Error).message || "Couldn't remove the example";
    }
  }

  // "Use for another member…": the copy goes to that member, on their days, and opens in their chat.
  let members = $state<ClientDto[] | null>(null);
  let membersOpen = $state<string | null>(null);
  async function pickMember(e: ProgramExampleDto) {
    membersOpen = membersOpen === e.id ? null : e.id;
    if (membersOpen && !members) {
      try {
        members = await api.clients();
      } catch (err) {
        error = (err as Error).message || "Couldn't load your members";
      }
    }
    // The member search opens ready to type in.
    if (membersOpen) {
      await tick();
      document.querySelector<HTMLInputElement>(`#ex-${e.id} .for input`)?.focus();
    }
  }
  const memberOptions = $derived((members ?? []).filter((m) => m.id !== clientId).map((m) => ({ value: m.id, label: m.name })));
  let forOther = $state<Record<string, { program: ProgramDto; name: string; href: string }>>({});
  async function clearFilters(ev: MouseEvent) {
    const bar = (ev.currentTarget as HTMLElement).closest(".filters");
    query = "";
    level = "";
    fdays = "";
    await tick();
    bar?.querySelector<HTMLInputElement>("input")?.focus();
  }

  async function copyFor(e: ProgramExampleDto, memberId: string) {
    const m = members?.find((x) => x.id === memberId);
    if (!m || busy) return;
    busy = e.id;
    error = null;
    try {
      const p = await api.createProgram(toReuseInput(e, m.id, daysOf(m)));
      const url = new URL(page.url);
      url.pathname = url.pathname.replace(/\/plan\/[^/]+/, `/plan/${m.id}`);
      for (const k of ["draft", "hand"]) url.searchParams.delete(k);
      url.searchParams.set("program", p.id);
      forOther[e.id] = { program: p, name: m.name.split(/\s+/)[0], href: url.pathname + url.search };
      membersOpen = null;
      await tick();
      document.querySelector<HTMLElement>(`#ex-${e.id} [data-act='other']`)?.focus();
    } catch (err) {
      error = (err as Error).message || "Couldn't copy it";
    } finally {
      busy = null;
    }
  }

  /* ---------------- schemes ---------------- */

  const choices = $derived(examples ? schemeChoices(schemes, hidden, client) : []);
  const own = $derived(choices.filter((c) => c.mine));

  // Hide a preset, or delete one of yours, here as on the schemes page.
  async function hideScheme(c: SchemeChoice) {
    error = null;
    try {
      if (c.mine) {
        await api.deleteScheme(c.value);
        schemes = schemes.filter((x) => x.id !== c.value);
      } else {
        hidden = await api.setSchemePresetHidden(c.value.replace(/^preset:/, ""), true);
      }
      if (compare === c.value) compare = null;
      await refocus();
    } catch (err) {
      error = (err as Error).message || "Couldn't change your schemes";
    }
  }
  const presets = $derived(choices.filter((c) => !c.mine));
  const suggested = $derived(presets[0]?.value ?? null);
  /** One volume axis for every shape in the card, so they compare. */
  const scale = $derived(Math.max(120, ...choices.flatMap((c) => planIndexes({ weeks: c.weeks }).map((x) => x.vol))));
  let compare = $state<string | null>(null);
  /** The scheme Use this opened; the card unlocks once that draft closes (saved, thrown away or closed). */
  let picked = $state<string | null>(null);
  $effect(() => {
    if (!open) untrack(() => (picked = null));
  });
  const SHORT: Record<string, string> = { "+volume": "+vol", "+intensity": "+int" };
  const TONE: Record<string, string> = { "+volume": "vol", "+intensity": "int", deload: "dl", transition: "tr", test: "test" };
  const schemeLine = (c: SchemeChoice) =>
    [c.goal, c.phase ? (c.nextPhase ? `${c.phase} → ${c.nextPhase}` : c.phase) : null, `${c.weeks.length} weeks`].filter(Boolean).join(" · ");

  /* ---------------- blank / paste: the draft card ---------------- */

  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  /** "4 sessions a week · 2 cardio": cardio is counted apart, as the brief counts sessions. */
  function weekShape(sessions: readonly { kind?: string | null }[], tail = "") {
    const cardio = sessions.filter((x) => x.kind === "cardio").length;
    return `${plural(sessions.length - cardio, "session")}${tail}${cardio ? ` · ${cardio} cardio` : ""}`;
  }
  /** A draft being built by hand (not Paste notes still waiting for its notes). */
  const live = $derived(draft && !draft.pasting ? draft : null);
  const savedAs = $derived(outcome && "saved" in outcome ? outcome.saved : null);
  /** The name a blank draft opens with, before the canvas has reported its own. */
  const firstName = $derived(blankName(member, programs.length === 0));

  /** The member's training days ("Mon · Wed · Sun"; ISO weekdays, 7 = Sunday). */
  const days = $derived(client?.trainingDays?.length ? client.trainingDays.map(dayShort).join(" · ") : null);
</script>

{#snippet schemeRow(c: SchemeChoice)}
  <li class="srow" class:on={picked === c.value}>
    <div class="shead">
      <b class="sname">{c.name}</b>
      {#if c.value === suggested}<Pill tone="good">Suggested</Pill>{/if}
      {#if c.mine}<Pill tone="neutral">yours</Pill>{/if}
      <span class="grow"></span>
      <button
        type="button"
        class="lnk use"
        disabled={!!picked && picked !== c.value}
        onclick={() => {
          picked = c.value;
          onopen("blank", c.value);
        }}
      >
        {#if picked === c.value}<Icon name="check" />Picked{:else}Use this{/if}
      </button>
    </div>
    <p class="what">{schemeLine(c)}</p>
    <ol class="cells" aria-label="{c.name}, week by week">
      {#each c.weeks as w (w.week)}
        <li class="cell {TONE[w.directive] ?? ''}"><span class="wk">W{w.week}</span><b>{SHORT[w.directive] ?? w.directive}</b></li>
      {/each}
    </ol>
    <button type="button" class="lnk more" aria-expanded={compare === c.value} onclick={() => (compare = compare === c.value ? null : c.value)}>
      <Icon name="chevron" />{compare === c.value ? "Hide week by week" : "Week by week"}
    </button>
    {#if compare === c.value}
      <div class="detail">
        {#if c.summary}<p class="sum">{c.summary}</p>{/if}
        <div class="shape"><SchemeShape weeks={c.weeks} {scale} /><span>Planned volume, week 1 = 100</span></div>
        <SchemeScore weeks={c.weeks} name={c.name} />
        <div class="sacts">
          {#if c.mine}
            <ConfirmButton label="Delete scheme" confirmLabel="Really delete?" variant="ghost" armedVariant="danger" small disabled={picked === c.value} onconfirm={() => hideScheme(c)} />
            <span class="hint">Plans that use it keep their weeks.</span>
          {:else}
            <Button small variant="ghost" disabled={picked === c.value} onclick={() => hideScheme(c)}>{#snippet icon()}<Icon name="eye" />{/snippet}Hide preset</Button>
            <span class="hint">It leaves your scheme menus. Show it again on <a class="lnk" href="/schemes">Progression schemes</a>.</span>
          {/if}
        </div>
      </div>
    {/if}
  </li>
{/snippet}

<div class="text">
  {#if start === "blank"}
    Here's an empty draft for {member}{client && programs.length === 0 ? "'s first program" : ""}: {client?.sessionsPerWeek ?? 3} sessions{days ? ` (${days})` : ""}, the weeks from your scheme. Add exercises in the draft, then save it as a draft, or save it and let me fill the rest of the block.
  {:else if start === "paste"}
    Paste the plan into the draft. I read it, you check what I read, then Use this fills a draft you finish by hand. Nothing is saved until you save it.
  {:else if start === "copy"}
    {#if block}
      Here's {member}'s last block. Copying it makes a new draft program with the same weeks and sessions, the working weights up {COPY_LOAD_STEP_PERCENT}% and the same RPE targets. Change anything in the program before you activate it.
    {:else}
      {member} has no past block to copy. Start blank, or from an example that fits.
    {/if}
  {:else if start === "example"}
    {#if loadError || !examples}
      Here are your examples, the ones closest to {member}'s goal, level and days first.
    {:else if !examples.length}
      Your example library is empty, so there's nothing to copy yet.
    {:else if fits?.fit.length}
      {#if fits.fit.length === 1}
        This one matches {member} on goal, level and days. Copy it as a draft program, then change it to fit.
      {:else}
        These match {member} on goal, level and days. Copy one as a draft program, then change it to fit.
      {/if}
    {:else}
      None of your examples match {member}'s goal, level and days yet, so here's the whole library. Copy one as a draft program, then change it to fit.
    {/if}
  {:else}
    Here's every scheme you can start from. The first preset is the one I'd pick for {member}. Each cell is a week.
  {/if}
</div>

{#if start === "blank" || start === "paste"}
  {#if savedAs}
    {@const p = savedAs}
    <DraftCardFace
      title="Saved as ‘{p.name}’"
      meta="{plural(p.weeks.length, 'week')} · {weekShape(p.weeks[0]?.sessions ?? [])} · draft program"
      go="Open program"
      cells={p.weeks.map((w) => ({ label: `W${w.week}`, done: true }))}
      cellsLabel="{plural(p.weeks.length, 'week')} saved"
      onopen={() => onprogram(p)}
    />
  {:else if outcome}
    <DraftCardFace title={start === "paste" ? "Paste notes" : "Blank draft"} meta="Discarded · nothing was saved" icon="x" off />
    <div class="follow"><Button small onclick={() => onopen("blank")}>{#snippet icon()}<Icon name="pencil" />{/snippet}Start blank again</Button></div>
  {:else if start === "paste" && !live}
    <DraftCardFace
      title="Paste notes"
      meta={open ? "Open beside the chat · nothing built yet" : "Paste a plan you already wrote · nothing is saved until you save it"}
      icon="file"
      go={open ? "Open beside" : "Open"}
      pressed={open}
      {open}
      onopen={() => onopen("paste")}
    />
  {:else if live}
    <DraftCardFace
      title={live.name}
      meta="{plural(live.weeks, 'week')} · {plural(live.sessions, 'session')} · not saved"
      go={open ? "Open beside" : "Open"}
      pressed={open}
      {open}
      cells={live.ready.map((done, i) => ({ label: `W${i + 1}`, done }))}
      cellsLabel="{live.ready.filter(Boolean).length} of {plural(live.weeks, 'week')} ready: every session has its main exercise"
      onopen={() => onopen("blank")}
    />
  {:else}
    <DraftCardFace
      title={firstName}
      meta="{plural(client?.sessionsPerWeek ?? 3, 'session')} a week · kept on this device until you save it"
      go={open ? "Open beside" : "Open"}
      pressed={open}
      {open}
      onopen={() => onopen("blank")}
    />
  {/if}
{:else if start === "copy"}
  {#if block}
    {@const m = made.copy}
    <div class="card">
      <div class="row">
        <span class="ico" aria-hidden="true"><Icon name="layers" /></span>
        <div class="rt">
          <b>{block.name}</b>
          <span class="meta">{block.weeks.length} weeks · {weekShape(block.weeks[0]?.sessions ?? [], " a week")} · {block.status === "active" ? "running now" : "archived"}</span>
        </div>
      </div>
      <div class="acts">
        {#if m}
          <span class="done"><Icon name="check" />Copied into “{m.name}”</span>
          <Button small onclick={() => onprogram(m)}>Open program</Button>
        {:else}
          <Button small variant="primary" disabled={!!busy} onclick={() => copy("copy", copyBlockInput(block, clientId))}>
            {#snippet icon()}<Icon name="layers" />{/snippet}{busy === "copy" ? "Copying…" : `Copy as “${nextBlockName(block.name)}”`}
          </Button>
        {/if}
      </div>
    </div>
  {:else}
    <div class="follow">
      <Button small onclick={() => onopen("blank")}>{#snippet icon()}<Icon name="pencil" />{/snippet}Start blank</Button>
      <Button small onclick={() => onstart("example")}>{#snippet icon()}<Icon name="book" />{/snippet}From an example</Button>
    </div>
  {/if}
{:else}
  <div class="card">
    <div class="head">
      <h3 tabindex="-1" bind:this={heading}>{start === "example" ? (examples && !fits?.fit.length ? "Your examples" : `Examples that fit ${member}`) : "Periodization schemes"}</h3>
      <span class="grow"></span>
      <span class="src">{start === "example" ? (examples && !fits?.fit.length ? `${examples.length} in your library` : "matched on goal, level and days") : examples ? `${choices.length} schemes` : ""}</span>
    </div>
    {#if loadError}
      <p class="pad bad" role="alert">{loadError} <Button small variant="ghost" onclick={load}>Try again</Button></p>
    {:else if !examples}
      <div class="pad" aria-busy="true"><Skeleton h="56px" w="100%" /><Skeleton h="56px" w="100%" /></div>
    {:else if start === "example"}
      {#if !examples.length}
        <p class="pad hint">Your example library is empty. Mark an approved block as an example from its program, then it shows here.</p>
      {:else}
        <div class="filters" role="search" aria-label="Search your examples">
          <div class="q"><InputSearch label="Search examples" placeholder="Search by name, goal or note" bind:value={query} /></div>
          <SelectPrefixed prefix="Level" options={LEVELS} value={level} onchange={(v) => (level = v as typeof level)} />
          <SelectPrefixed prefix="Days" options={DAYS} value={String(fdays)} onchange={(v) => (fdays = v === "" ? "" : Number(v))} />
          {#if filtering}<Button small variant="ghost" onclick={clearFilters}>Clear</Button>{/if}
        </div>
        {#if filtering}<p class="pad hint" role="status">{plural(rows.length, "example")} in your library match.</p>{/if}
        <ul class="list">
          {#each rows as { e, closest } (e.id)}
            {@const m = made[e.id]}
            {@const other = forOther[e.id]}
            <li class="erow" id="ex-{e.id}">
              <div class="shead">
                <b class="sname">{e.program.name}</b>
                {#if closest}<Pill tone="good">closest</Pill>{/if}
              </div>
              <p class="what">{exampleMeta(e)}</p>
              {#if e.note}<p class="what">{e.note}</p>{/if}
              {#if editing === e.id}
                <ExampleForm
                  initial={{ goal: e.goal, level: e.level, note: e.note ?? "" }}
                  lead="What members are matched on. The program itself doesn't change."
                  submitLabel="Save example"
                  busyLabel="Saving…"
                  busy={exBusy}
                  error={exError}
                  onsubmit={(mk) => saveExample(e, mk)}
                  oncancel={() => (editing = null)}
                />
              {/if}
              <div class="acts">
                {#if m}
                  <span class="done"><Icon name="check" />Copied</span>
                  <Button small onclick={() => onprogram(m)}>Open program</Button>
                {:else}
                  <Button small disabled={!!busy} onclick={() => copy(e.id, toReuseInput(e, clientId, daysOf(client)))}>
                    {#snippet icon()}<Icon name="layers" />{/snippet}{busy === e.id ? "Copying…" : "Copy as a draft"}
                  </Button>
                {/if}
                <Button small variant="ghost" aria-expanded={membersOpen === e.id} onclick={() => pickMember(e)}>Use for another member…</Button>
                <span class="grow"></span>
                <Button small variant="ghost" data-act="edit" aria-expanded={editing === e.id} onclick={() => ((editing = editing === e.id ? null : e.id), (exError = null))}>Edit</Button>
                <ConfirmButton label="Remove" confirmLabel="Remove from examples?" variant="ghost" armedVariant="danger" small onconfirm={() => removeExample(e)} />
              </div>
              {#if membersOpen === e.id}
                <div class="other">
                  {#if !members}
                    <Skeleton h="32px" w="220px" />
                  {:else if memberOptions.length}
                    <div class="for">
                      <SelectCombobox label="Copy for" placeholder="Copy as a draft for…" emptyText="No members match" options={memberOptions} onchange={(v) => copyFor(e, v)} />
                      <span class="hint">A draft program for them, on their training days. Nothing is activated.</span>
                    </div>
                  {:else}
                    <span class="hint">You have no other members.</span>
                  {/if}
                </div>
              {/if}
              {#if other}
                <p class="copied"><Icon name="check" /> Copied for {other.name} as “{other.program.name}” · <a class="lnk" data-act="other" href={other.href}>Open in {other.name}'s chat</a></p>
              {/if}
            </li>
          {/each}
        </ul>
        <p class="pad hint">Copy as a draft copies the example's weeks into a new draft program for {member}, without its description. Nothing is activated.</p>
        {#if fits && fits.fit.length && fits.rest.length}
          <button type="button" class="lnk all" aria-expanded={showAll} onclick={() => (showAll = !showAll)}>
            {showAll ? "Show the closest only" : `Show all examples (${examples.length})`}
          </button>
        {/if}
      {/if}
    {:else}
      <ul class="list">
        {#if own.length}<li class="grp" aria-hidden="true">Your schemes</li>{/if}
        {#each own as c (c.value)}{@render schemeRow(c)}{/each}
        {#if presets.length}<li class="grp" aria-hidden="true">Presets</li>{/if}
        {#each presets as c (c.value)}{@render schemeRow(c)}{/each}
      </ul>
      <p class="pad hint">Want something else? Pick the closest, then change any week on the draft's Plan tab, or set each week yourself (Custom).</p>
    {/if}
  </div>
{/if}
{#if error}<p class="err" role="alert">{error}</p>{/if}

<style>
  .text {
    font-size: 15px;
    line-height: 1.6;
    color: var(--ink);
  }
  .card {
    margin-top: 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    overflow: hidden;
    min-width: 0;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--line);
    background: var(--well);
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--line-soft);
  }
  .filters .q {
    flex: 1 1 14em;
    min-width: 0;
  }
  .other {
    margin-top: 8px;
  }
  .for {
    display: grid;
    gap: 4px;
    max-width: 320px;
  }
  .copied {
    margin: 8px 0 0;
    font-size: 12.5px;
    color: var(--good);
  }
  .copied :global(svg) {
    width: 14px;
    height: 14px;
    vertical-align: -2px;
  }
  .copied .lnk {
    display: inline;
    padding: 0;
  }
  .sacts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .head h3 {
    margin: 0;
    font: 600 13px/1.3 var(--font-ui);
  }
  .head h3:focus {
    outline: none;
  }
  .src {
    font-size: 12px;
    color: var(--muted);
  }
  .grow {
    flex: 1;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 14px;
  }
  .ico {
    width: 32px;
    height: 32px;
    flex: none;
    display: grid;
    place-items: center;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--well);
    color: var(--muted);
  }
  .ico :global(svg) {
    width: 15px;
    height: 15px;
  }
  .rt {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .rt b {
    font: 600 13.5px/1.3 var(--font-ui);
    overflow-wrap: anywhere;
  }
  .meta,
  .what {
    font-size: 12px;
    line-height: 1.45;
    color: var(--muted);
  }
  .what {
    margin: 2px 0 0;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 0 14px 12px;
  }
  .erow .acts {
    padding: 8px 0 0;
  }
  .done {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    color: var(--good);
  }
  .done :global(svg) {
    width: 13px;
    height: 13px;
  }
  .follow {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .grp {
    padding: 10px 14px 0;
    font: 600 11px/1.2 var(--font-ui);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .srow,
  .erow {
    padding: 12px 14px;
    border-bottom: 1px solid var(--line);
    min-width: 0;
  }
  .grp + .srow {
    border-top: 0;
  }
  .srow.on {
    background: var(--well);
  }
  .shead {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
  }
  .sname {
    font: 600 13.5px/1.3 var(--font-ui);
    overflow-wrap: anywhere;
  }
  /* each week a framed cell, tinted flat by its push, as the mock's scheme cards */
  .cells {
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 8px 0 0;
    padding: 0;
  }
  .cell {
    flex: 1 1 0;
    min-width: 64px;
    max-width: 128px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 6px 8px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
    --tone: var(--muted);
  }
  .cell .wk {
    font: 500 11px/1 var(--font-mono);
    color: var(--muted);
  }
  .cell b {
    font: 600 12px/1.1 var(--font-ui);
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .cell.vol {
    --tone: var(--good);
  }
  .cell.int {
    --tone: var(--warn);
  }
  .cell.tr,
  .cell.test {
    --tone: var(--blue);
  }
  .cell.vol,
  .cell.int,
  .cell.tr,
  .cell.test,
  .cell.dl {
    border-color: color-mix(in srgb, var(--tone) 35%, var(--line));
    background: color-mix(in srgb, var(--tone) 10%, var(--surface));
  }
  .cell.vol b,
  .cell.int b,
  .cell.tr b,
  .cell.test b {
    color: color-mix(in srgb, var(--tone) 80%, var(--ink));
  }
  .lnk {
    appearance: none;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 28px;
    padding: 0 4px;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--blue);
    font: 500 13px var(--font-ui);
    cursor: pointer;
  }
  .lnk:disabled {
    color: var(--faint);
    cursor: default;
  }
  .lnk:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }
  .lnk :global(svg) {
    width: 13px;
    height: 13px;
  }
  .use {
    flex: none;
  }
  .more {
    margin-top: 6px;
    font-size: 12px;
    color: var(--muted);
  }
  .more[aria-expanded="false"] :global(svg) {
    transform: rotate(-90deg);
  }
  .detail {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 6px;
    min-width: 0;
    overflow-x: auto;
  }
  .sum {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--ink);
  }
  .shape {
    display: flex;
    align-items: flex-end;
    gap: 10px;
    font-size: 11.5px;
    color: var(--muted);
  }
  .pad {
    margin: 0;
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  p.pad {
    display: block;
  }
  .hint {
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--muted);
  }
  .bad {
    color: var(--bad);
    font-size: 13px;
  }
  .all {
    margin: 0 10px 10px;
  }
  .err {
    margin: 8px 0 0;
    font-size: 13px;
    color: var(--bad);
  }
  @media (pointer: coarse) {
    .lnk {
      min-height: 40px;
    }
  }
</style>
