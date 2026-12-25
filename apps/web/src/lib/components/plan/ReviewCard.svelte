<script lang="ts">
  import { modelName } from "./ModelMenu.svelte";
  import { tick } from "svelte";
  import { diffDrafts, draftWeek, mergeWeekChanges, weekRangeLabel, type SlotChange, type WeeksChange } from "@pt/shared";
  import type { ClientDto, ExerciseDto, GenerationDto, ProgramDto } from "$lib/api/types";
  import { renderMarkdown } from "$lib/chatRefine";
  import { ago, basisCompare, draftCheckSummary, draftSessionTags, historyEntries, newExerciseNames, planChanges, rationaleByDay, reviewChecks, reviewQuad } from "$lib/draftReview";
  import { effortSummary } from "$lib/effort";
  import { revisionChain } from "$lib/generation";
  import { cutShortWarning, goLiveHint as reviewGoLiveHint, liveDaysLeft, pastStartWarning } from "$lib/plan/review";
  import { localDateOf } from "@pt/shared";
  import { weekdayDayMonth } from "$lib/programEdit";
  import Verdict from "$lib/components/Verdict.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import InputDate from "$lib/ui/InputDate.svelte";
  import InputNote from "$lib/ui/InputNote.svelte";
  import LinkButton from "$lib/ui/LinkButton.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import ToggleChip from "$lib/ui/ToggleChip.svelte";

  /**
   * The review of an AI draft, as a card in the plan chat (the mock's review card). The canvas
   * beside the chat keeps showing the draft's weeks; this card holds the decision:
   *
   * - the head: the draft's name, its version and where it stands (Not live, Approved, Live, Applied,
   *   Rejected), then who drafted it and from what, and four figures at a glance (against the block
   *   it builds on: Kept, Added, Removed, Changed);
   * - what changed against that block ("Week 1 against the last week of “Accumulation”"), then since the
   *   version before (links open the draft with its changes marked, or Compare on the canvas), and
   *   how the draft evolved;
   * - the checks for the week the canvas shows, with "Go to week N" for the weeks that have one;
   * - why the AI wrote it this way and why these sessions (folded), the summary for the member, and
   *   How is this draft?;
   * - the foot: "Plans to start", Reject (reason tags and a note), Save as draft (approved, no start
   *   date) and Approve (approved and live on that date); once decided, what happened, the exercises
   *   it added to the library, and the next step (Activate now, Open program, Draft again).
   *
   * On a phone the foot sticks to the bottom of the chat while the card is on screen (`.decide`:
   * the page lifts the Feedback pill over it).
   */
  interface Props {
    /** The chain's newest written version: the one decided on. */
    gen: GenerationDto;
    gens: GenerationDto[];
    client: ClientDto;
    /** The program the draft was written from ("built on …"). */
    basis?: ProgramDto | null;
    /** The program it was approved into: the new draft program, or the live one a week or fill wrote into. */
    program?: ProgramDto | null;
    /** The training goal the block takes when approved (a week's or fill's: its program's), by name. */
    goalName?: string | null;
    /** The member's live program now, when it isn't `program` (it stays live until this is activated). */
    liveName?: string | null;
    /** That live program: Approve cuts it short when it still has days left. */
    liveProgram?: ProgramDto | null;
    /** The program the approved one replaced when it went live (moved to the archive). */
    archived?: string | null;
    catalogById: ReadonlyMap<string, Pick<ExerciseDto, "movementPatterns" | "name">>;
    /** The week the canvas shows: the checks follow it. */
    week?: number | null;
    approving?: boolean;
    rejecting?: boolean;
    activating?: boolean;
    /** Why the last approve or reject was refused. */
    error?: string | null;
    /** Why the decision waits (a version still building). */
    hold?: string | null;
    /** "Plans to start": the date Approve makes it live on. */
    startsOn?: string;
    /** Approve; a block goes live on "Plans to start". */
    onapprove: () => void;
    onreject: (reason: string) => void;
    /** Save as draft: approve a block without a start date (a draft program, not live). */
    onsave: () => void;
    onactivate: () => void;
    onagain: () => void;
    /** Show week `n` in the canvas. */
    onweek: (n: number) => void;
    /** Open the canvas on the block plan. */
    onplan: () => void;
    /** Open the canvas with this version's changes marked, at `week`. */
    onchanges: (week: number | null) => void;
    /** Compare two versions on the canvas. */
    oncompare?: (a: number, b: number) => void;
    /** The card came on screen or left it. */
    onscreen?: (on: boolean) => void;
    /** Open the program it made in the program panel beside the chat. */
    onopenprogram: (programId: string) => void;
  }

  let {
    gen,
    gens,
    client,
    basis = null,
    program = null,
    goalName = null,
    liveName = null,
    liveProgram = null,
    archived = null,
    catalogById,
    week = null,
    approving = false,
    rejecting = false,
    activating = false,
    error = null,
    hold = null,
    startsOn = $bindable(""),
    onapprove,
    onreject,
    onsave,
    onactivate,
    onagain,
    onweek,
    onplan,
    onchanges,
    oncompare,
    onscreen,
    onopenprogram,
  }: Props = $props();

  let cardEl = $state<HTMLElement | null>(null);
  $effect(() => {
    if (!cardEl || !onscreen || typeof IntersectionObserver === "undefined") return;
    const report = onscreen;
    const io = new IntersectionObserver(([e]) => report(e.isIntersecting));
    io.observe(cardEl);
    return () => {
      io.disconnect();
      report(false);
    };
  });

  const uid = $props.id();
  const draft = $derived(gen.draft!);
  const first = $derived(client.name.split(/\s+/)[0]);
  const chain = $derived(revisionChain(gens, gen.id));
  const version = $derived(chain.length);
  const prev = $derived(chain.length >= 2 ? chain[chain.length - 2] : null);
  const isWeek = $derived(gen.kind === "week");
  const isFill = $derived(gen.kind === "fill");
  const isBlock = $derived(!isWeek && !isFill);
  const rejected = $derived(gen.status === "rejected");
  const approved = $derived(gen.status === "approved");
  const live = $derived(approved && program?.status === "active");
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

  // —— the head ————————————————————————————————————————————————————————
  const planEdit = $derived(gen.manualEdit && gen.revisionMessage === "Block plan edited by you");
  const who = $derived(
    planEdit
      ? `plan edited by you · sessions by ${modelName(gen.model)}`
      : gen.manualEdit
        ? `edited by you · drafted by ${modelName(gen.model)}`
        : `drafted by ${modelName(gen.model)}${gen.effort ? ` (${effortSummary(gen.effort)})` : ""}`,
  );
  const from = $derived(basis ? `built on “${basis.name}” + 8 weeks of logs` : "cold start");

  // —— checks ——————————————————————————————————————————————————————————
  const summary = $derived(draftCheckSummary(draft, client.sessionsPerWeek, catalogById, client, isBlock));
  // Against the block it builds on: a new block's week 1 against its last week; a week or fill
  // (written into that program) against the week before.
  const vsBasis = $derived(basisCompare(draft, basis, !isBlock, (eid) => catalogById.get(eid)?.name));
  const quad = $derived(vsBasis?.quad ?? reviewQuad(draft, summary.warn));
  const basisHead = $derived(
    vsBasis && basis ? (vsBasis.lastWeek ? `Week ${vsBasis.week} against the last week of “${basis.name}”` : `Week ${vsBasis.week} against week ${vsBasis.against}`) : "",
  );
  const basisTags = $derived(draftSessionTags(draft.weeks.find((w) => w.week === vsBasis?.week)?.sessions ?? []));
  const SHOW_BASIS = 8;
  const multiWeek = $derived(draft.weeks.length > 1);
  const shownWeek = $derived(
    week != null && draft.weeks.some((w) => w.week === week) ? week : (summary.firstWeek ?? (draft.weeks.find((w) => !w.locked) ?? draft.weeks[0])?.week ?? 1),
  );
  const shown = $derived(draftWeek(draft, shownWeek));
  const checks = $derived(reviewChecks(shown, client.sessionsPerWeek, catalogById, client));
  const otherWeeks = $derived(
    multiWeek
      ? draft.weeks
          .filter((w) => w.week !== shown.week)
          .map((w) => ({ week: w.week, n: reviewChecks(w, client.sessionsPerWeek, catalogById, client).filter((c) => c.tone === "warn").length }))
          .filter((w) => w.n > 0)
      : [],
  );
  const plan = $derived(draft.phasing ?? null);
  const noDeload = $derived(isBlock && plan !== null && !(plan.weeks ?? []).some((w) => w.directive === "deload"));

  // —— since the version before ———————————————————————————————————————————
  const tags = $derived(draftSessionTags(shown.sessions));
  const slotChanges = $derived(prev?.draft ? diffDrafts(prev.draft, draft).filter((c) => c.kind !== "plan") : []);
  const sinceRows = $derived(mergeWeekChanges(slotChanges));
  const planDelta = $derived(prev?.draft ? planChanges(prev.draft.phasing ?? null, plan) : []);
  const keptRows = $derived(mergeWeekChanges(gen.discardedChanges ?? []));
  const changeCount = $derived(sinceRows.length + planDelta.length);
  const firstChanged = $derived(slotChanges.map((c) => c.week).find((w): w is number => w != null) ?? null);
  const weeksLabel = (c: { weeks: number[] }) => (c.weeks.length && c.weeks.length < draft.weeks.length ? `W${c.weeks.join(", W")} · ` : "");
  const where = (c: WeeksChange) => `${weeksLabel(c)}${tags[c.day - 1] ?? `Session ${c.day}`}`;
  /** A session whose only change is its name ("Session 1 renamed: Lower — squat → Lower"). */
  const renamed = (c: SlotChange) => c.kind === "session" && c.from != null && c.to === c.exercise;
  const sign = (c: SlotChange) => (c.kind === "added" ? "add" : c.kind === "removed" ? "del" : "chg");
  const SHOW = 5;

  // —— why, and the summary for the member ——————————————————————————————
  const byDay = $derived(rationaleByDay(draft.rationale, shown.sessions.length, shown.sessions));
  const why = $derived(byDay.general.join("\n\n"));
  const whyDays = $derived(byDay.days.map((t, d) => ({ tag: tags[d] ?? `Session ${d + 1}`, text: t.join("\n\n") })).filter((d) => d.text));

  // —— how this draft evolved ——————————————————————————————————————————————
  const evolved = $derived(
    historyEntries(chain)
      .map((h, i) => ({
        ...h,
        changes: i > 0 && chain[i - 1].draft && h.generation.draft ? diffDrafts(chain[i - 1].draft!, h.generation.draft).length : 0,
      }))
      .reverse(),
  );

  // —— the decision ——————————————————————————————————————————————————————
  let rejectOpen = $state(false);
  let reason = $state("");
  /** Reason tags: one tap each, composed into the reason text ahead of the note. */
  const REJECT_TAGS = ["Too much volume", "Too little volume", "Wrong exercises", "Ignores a limitation", "Wrong schedule", "Not how I'd program it"];
  let picked = $state<string[]>([]);
  const toggleTag = (t: string) => (picked = picked.includes(t) ? picked.filter((x) => x !== t) : [...picked, t]);
  const rejectText = $derived([picked.join("; "), reason.trim()].filter(Boolean).join(". "));
  /** The exercises this draft adds to the library, read when Approve or Save as draft is pressed (the catalog has them after). */
  let addedNames = $state<string[] | null>(null);
  function decide(save: boolean) {
    // Unknown until the catalogue has loaded: say nothing rather than call every exercise new.
    addedNames = catalogById.size ? newExerciseNames(draft, catalogById) : null;
    if (save) onsave();
    else onapprove();
  }
  const addedLine = $derived(
    addedNames?.length ? `${plural(addedNames.length, "new exercise")} added to your library: ${addedNames.join(", ")}.` : null,
  );
  // Approve makes a block live at once (Week 1 on "Plans to start"): the hint says so, and warns when
  // that cuts the live block short or the planned date (pre-filled from the brief) has passed.
  const today = localDateOf(Date.now());
  const goLiveHint = $derived(isBlock ? reviewGoLiveHint(startsOn, liveName) : null);
  const cutShort = $derived(isBlock ? cutShortWarning(liveName, liveDaysLeft(liveProgram, today), startsOn, today, first) : null);
  const pastStart = $derived(isBlock ? pastStartWarning(startsOn, today) : null);
  const fillWrites = $derived(isFill ? draft.weeks.filter((w) => !w.locked).map((w) => w.week) : []);
  const approveLabel = $derived(
    approving
      ? isBlock
        ? "Approving…"
        : "Applying…"
      : isFill
        ? `Apply: rewrite ${weekRangeLabel(fillWrites)}`
        : isWeek
          ? `Apply v${version} to week ${gen.targetWeek ?? ""}`
          : "Approve",
  );
  const lockLine = $derived(
    isFill ? `Rewrites ${weekRangeLabel(fillWrites)}; your weeks stay as written.` : isWeek ? `${first} sees week ${gen.targetWeek ?? ""} once you apply it.` : null,
  );
  const pill = $derived<{ tone: "good" | "warn" | "bad" | "neutral"; text: string; tick?: boolean }>(
    rejected
      ? { tone: "bad", text: "Rejected" }
      : approved && !isBlock
        ? { tone: "good", text: "Applied", tick: true }
        : live
          ? { tone: "good", text: "Live", tick: true }
          : approved
            ? { tone: "good", text: "Approved · not live", tick: true }
            : { tone: "warn", text: "Not live" },
  );

  const rejectedLine = $derived(`Rejected · ${first}'s program didn't change.${gen.rejectReason?.trim() ? ` Reason: ${gen.rejectReason.trim()}` : ""}`);
  const liveLine = $derived(
    [`${first} sees week 1 in the portal now.`, archived ? `${archived} moved to the archive.` : null, program?.startsOn ? `Week 1 starts ${weekdayDayMonth(program.startsOn)}.` : null]
      .filter(Boolean)
      .join(" "),
  );
  const approvedLine = $derived(
    [
      liveName ? `“${liveName}” stays live until you activate this.` : `${first} has no live program, so activating makes this live.`,
      startsOn ? `You plan to start it ${weekdayDayMonth(startsOn)}.` : null,
    ]
      .filter(Boolean)
      .join(" "),
  );

  // The foot's Reject hides while the reason form is open (its own Reject draft decides): focus
  // moves into the form, and back to Reject when it closes.
  async function startReject() {
    rejectOpen = true;
    await tick();
    document.getElementById(`${uid}-rj`)?.querySelector<HTMLElement>("button")?.focus();
  }
  async function keepIt() {
    rejectOpen = false;
    await tick();
    document.getElementById(`${uid}-foot`)?.querySelector<HTMLElement>('[data-act="reject"]')?.focus();
  }
</script>

<section class="card" aria-labelledby="{uid}-t" bind:this={cardEl}>
  <div class="head">
    <h3 id="{uid}-t" tabindex="-1">{draft.name}</h3>
    <span class="vtag">v{version}</span>
    <span class="grow"></span>
    <Pill tone={pill.tone}>{#if pill.tick}<Icon name="check" />{/if}{pill.text}</Pill>
  </div>
  <p class="meta" aria-label="About this draft">
    <span>v{version}</span><span>{who}</span><span>{ago(gen.createdAt)}</span><span>{from}</span>
    {#if goalName}<span class="goal">goal <Pill>{goalName}</Pill></span>{/if}
    {#if gen.exampleProgramIds.length > 0}<span>shaped by {plural(gen.exampleProgramIds.length, "example program")}</span>{/if}
  </p>
  <div class="quad" role="list" aria-label="At a glance">
    {#each quad as q (q.label)}<div role="listitem" class={q.tone}><b>{q.value}</b><span>{q.label}</span></div>{/each}
  </div>

  {#if vsBasis}
    <section class="rv" aria-label="What changed">
      <h4 class="rv-h">{basisHead} <span class="cnt">{plural(vsBasis.changes.length, "change")}</span></h4>
      {#if vsBasis.changes.length === 0}
        <p class="rv-none">No changes.</p>
      {:else}
        {#snippet basisRows(list: SlotChange[])}
          <div class="diff">
            {#each list as c, i (i)}
              <div class="drow">
                <span class="sign {sign(c)}" aria-hidden="true">{c.kind === "added" ? "+" : c.kind === "removed" ? "−" : "~"}</span>
                <span>
                  <span class="sr">{c.kind === "added" ? "Added: " : c.kind === "removed" ? "Removed: " : "Changed: "}</span>
                  {#if c.kind === "swap"}<s>{c.from}</s> → <b>{c.to}</b>
                  {:else if c.kind === "rx"}<b>{c.exercise}</b> · <span class="rx"><s>{c.from}</s> → {c.to}</span>
                  {:else if renamed(c)}<b>{basisTags[c.day - 1] ?? `Session ${c.day}`} renamed:</b> <span class="rx"><s>{c.from}</s> → {c.to}</span>
                  {:else if c.kind === "session" || c.kind === "cardio"}<b>{c.kind === "cardio" ? `${c.exercise} cardio` : c.exercise}</b> · <span class="rx">{#if c.from}<s>{c.from}</s> → {/if}{c.to}</span>
                  {:else if c.kind === "added"}<b>{c.exercise}</b> · new <span class="rx">{c.to}</span>
                  {:else}<b>{c.exercise}</b> · removed <span class="rx">{c.from}</span>{/if}
                </span>
                <span class="where">{basisTags[c.day - 1] ?? `Session ${c.day}`}</span>
              </div>
            {/each}
          </div>
        {/snippet}
        {@render basisRows(vsBasis.changes.slice(0, SHOW_BASIS))}
        {#if vsBasis.changes.length > SHOW_BASIS}
          <details class="rv-more">
            <summary>{plural(vsBasis.changes.length - SHOW_BASIS, "more change")}</summary>
            {@render basisRows(vsBasis.changes.slice(SHOW_BASIS))}
          </details>
        {/if}
      {/if}
    </section>
  {/if}

  {#if prev}
    <section class="rv" aria-label="Since v{version - 1}">
      <h4 class="rv-h">Since v{version - 1} <span class="cnt">{plural(changeCount, "change")}</span></h4>
      {#if changeCount === 0}
        <p class="rv-none">No changes.</p>
      {:else}
        <div class="diff">
          {#each sinceRows.slice(0, SHOW) as c, i (i)}
            <div class="drow">
              <span class="sign {sign(c)}" aria-hidden="true">{c.kind === "added" ? "+" : c.kind === "removed" ? "−" : "~"}</span>
              <span>
                {#if c.kind === "swap"}<s>{c.from}</s> → <b>{c.to}</b>
                {:else if c.kind === "rx"}<b>{c.exercise}</b> · <span class="rx"><s>{c.from}</s> → {c.to}</span>
                {:else if renamed(c)}<b>{tags[c.day - 1] ?? `Session ${c.day}`} renamed:</b> <span class="rx"><s>{c.from}</s> → {c.to}</span>
                {:else if c.kind === "session" || c.kind === "cardio"}<b>{c.kind === "cardio" ? `${c.exercise} cardio` : c.exercise}</b> · <span class="rx">{#if c.from}<s>{c.from}</s> → {/if}{c.to}</span>
                {:else if c.kind === "added"}<b>{c.exercise}</b> · new <span class="rx">{c.to}</span>
                {:else}<b>{c.exercise}</b> · removed <span class="rx">{c.from}</span>{/if}
              </span>
              <span class="where">{where(c)}</span>
            </div>
          {/each}
          {#each planDelta as c, i (i)}
            <div class="drow"><span class="sign chg" aria-hidden="true">~</span><span><b>{c.where}</b> · {#if c.from}<s>{c.from}</s> → {/if}{c.to}</span><span class="where">block plan</span></div>
          {/each}
        </div>
        <p class="rv-src">
          {planEdit ? `Plan only — sessions are identical to v${version - 1}.` : gen.manualEdit ? "Edited by hand — no AI call." : "Read from the drafts, not from the AI's description."}
          {#if sinceRows.length > SHOW}{sinceRows.length - SHOW} more ·{/if}
          <LinkButton onclick={() => onchanges(firstChanged)}>Show them in the draft</LinkButton>
          {#if oncompare}· <LinkButton onclick={() => oncompare(version - 1, version)}>Compare</LinkButton>{/if}
        </p>
      {/if}
      {#if keptRows.length}
        <details class="rv-more">
          <summary>The AI also changed {plural(keptRows.length, "thing")} it wasn't asked to. Kept as before.</summary>
          <ul class="kept">
            {#each keptRows as c, i (i)}
              <li>
                <span class="where">{c.kind === "plan" ? "Block plan" : where(c)} ·</span>
                {#if c.kind === "swap"}kept {c.from} · AI tried <s>{c.to}</s>
                {:else if c.kind === "added"}AI tried to add <s>{c.exercise} {c.to}</s>
                {:else if c.kind === "removed"}kept {c.exercise} · AI tried to remove it
                {:else}{c.exercise}: kept {c.from ?? "none"} · AI tried <s>{c.to ?? "none"}</s>{/if}
              </li>
            {/each}
          </ul>
        </details>
      {/if}
    </section>
  {:else if !vsBasis}
    <section class="rv" aria-label="First draft">
      <h4 class="rv-h">First draft</h4>
      <p class="rv-none">Nothing to compare yet. {basis ? `It follows “${basis.name}”.` : "No previous program, so a cold start."}</p>
    </section>
  {/if}

  {#if evolved.length > 1}
    <details class="rv rv-why">
      <summary>How this draft evolved · {plural(evolved.length, "version")}</summary>
      <ol class="evo">
        {#each evolved as h (h.version)}
          <li>
            <span class="vtag">v{h.version}</span>
            <span class="evo-t">{h.version === 1 ? "First draft" : h.request ? `“${h.request}”` : h.manual ? "Edited by hand" : "AI revision"}</span>
            <span class="evo-m">{h.manual ? "You" : "AI"}{h.version > 1 ? ` · ${plural(h.changes, "change")}` : ""} · {ago(h.generation.createdAt)}</span>
          </li>
        {/each}
      </ol>
      {#if oncompare && version > 1}<p class="rv-src"><LinkButton onclick={() => oncompare(1, version)}>Compare v1 with v{version}</LinkButton></p>{/if}
    </details>
  {/if}

  <section class="rv" aria-label="Checks">
    <h4 class="rv-h">Checks <span class="cnt">{summary.warn ? `${summary.warn} to look at` : "all clear"}{multiWeek ? ` · week ${shown.week}` : ""}</span></h4>
    <ul class="chks">
      {#each checks as c, i (i)}
        <li class="chk {c.tone}">
          {#if c.tone === "ok"}<Icon name="check" />{:else if c.tone === "info"}<span class="dot" aria-hidden="true"></span>{:else}<b class="bang" aria-hidden="true">!</b>{/if}
          <span><span class="sr">{c.tone === "ok" ? "OK: " : c.tone === "info" ? "Info: " : "Check: "}</span>{c.text}</span>
          {#if c.tone === "warn" && multiWeek}<LinkButton onclick={() => onweek(shown.week)}>Go to week {shown.week}</LinkButton>{/if}
        </li>
      {/each}
      {#each otherWeeks as w (w.week)}
        <li class="chk warn">
          <b class="bang" aria-hidden="true">!</b>
          <span><span class="sr">Check: </span>Week {w.week}: {w.n} to look at</span>
          <LinkButton onclick={() => onweek(w.week)}>Go to week {w.week}</LinkButton>
        </li>
      {/each}
      {#if noDeload}
        <li class="chk warn">
          <b class="bang" aria-hidden="true">!</b>
          <span><span class="sr">Check: </span>No deload week in the plan</span>
          <LinkButton onclick={onplan}>Open plan</LinkButton>
        </li>
      {/if}
    </ul>
  </section>

  {#if why}
    <details class="rv rv-why">
      <summary>Why the AI wrote it this way</summary>
      <div class="md">{@html renderMarkdown(why)}</div>
    </details>
  {/if}
  {#if whyDays.length}
    <details class="rv rv-why">
      <summary>Why these sessions{multiWeek ? ` · week ${shown.week}` : ""}</summary>
      <dl class="md whyd">
        {#each whyDays as d, i (i)}<dt>{d.tag}</dt><dd>{@html renderMarkdown(d.text)}</dd>{/each}
      </dl>
    </details>
  {/if}

  {#if draft.clientSummary}
    <section class="rv" aria-label="Summary for {first}">
      <h4 class="rv-h">Summary for {first} <span class="cnt">AI-written · {first} doesn't see this</span></h4>
      <div class="md sumt">{@html renderMarkdown(draft.clientSummary)}</div>
    </section>
  {/if}

  {#if !rejected}
    <section class="rv rate" aria-label="Rate this draft">
      <span class="rv-q" id="{uid}-q">How is this draft?</span>
      <Verdict labelled subjectKind="generation" subjectId={gen.id} noun="draft" clientId={client.id} clientName={first} />
    </section>
  {/if}

  {#if rejectOpen && !approved && !rejected}
    <div class="reject" id="{uid}-rj">
      <div class="tags" role="group" aria-label="What's wrong with it">
        {#each REJECT_TAGS as t (t)}<ToggleChip on={picked.includes(t)} onclick={() => toggleTag(t)}>{t}</ToggleChip>{/each}
      </div>
      <InputNote
        label="Why reject v{version}?"
        id="{uid}-why"
        optional
        hint="Optional. The tags you pick go in first. Future drafts learn from it."
        rows={2}
        maxlength={2000}
        placeholder="e.g. Too much hinge volume for a beginner"
        bind:value={reason}
      />
      <div class="acts">
        <Button small variant="ghost" onclick={keepIt}>Keep it</Button>
        <Button small variant="danger" disabled={!!hold || approving} aria-disabled={rejecting || undefined} onclick={() => !rejecting && onreject(rejectText)}>{rejecting ? "Rejecting…" : "Reject draft"}</Button>
      </div>
    </div>
  {/if}

  {#if rejected}
    <div class="decide done bad">
      <Icon name="x" />
      <span>{rejectedLine}</span>
      <span class="acts"><Button small variant="primary" data-act="again" onclick={onagain}>Draft again</Button></span>
    </div>
  {:else if approved && !program}
    <div class="decide done"><Icon name="check" /><span>Approved. The program it made is no longer here.</span></div>
  {:else if approved && program && !isBlock}
    <div class="decide done">
      <Icon name="check" />
      <span>
        {isFill ? `${weekRangeLabel(fillWrites)} written into “${program.name}”. Weeks logged in the meantime were left as they were.` : `Week ${gen.targetWeek ?? ""} written into “${program.name}” · ${first} sees it now.`}
        {#if addedLine}<br /><span class="added">{addedLine}</span>{/if}
      </span>
      <span class="acts"><Button small data-act="open" onclick={() => program && onopenprogram(program.id)}>Open program</Button></span>
    </div>
  {:else if live && program}
    <div class="decide done">
      <Icon name="check" />
      <span><b>Live.</b> {liveLine}{#if addedLine}<br /><span class="added">{addedLine}</span>{/if}</span>
      <span class="acts"><Button small data-act="open" onclick={() => program && onopenprogram(program.id)}>Open program</Button></span>
    </div>
  {:else if approved && program}
    <div class="decide done">
      <Icon name="check" />
      <span><b>Approved, not live yet.</b> {approvedLine}{#if addedLine}<br /><span class="added">{addedLine}</span>{/if}</span>
      <span class="acts">
        <Button small data-act="open" onclick={() => program && onopenprogram(program.id)}>Open program</Button>
        <Button small variant="primary" data-act="activate" aria-disabled={activating || undefined} onclick={() => !activating && onactivate()}>{activating ? "Activating…" : "Activate now"}</Button>
      </span>
      {#if error}<p class="err" role="alert">{error}</p>{/if}
    </div>
  {:else}
    <!-- The date and what Approve does scroll with the card; only the buttons stick on a phone. -->
    {#if isBlock}
      <div class="when">
        <InputDate label="Plans to start" bind:value={startsOn} mondayOnly {today} min={today} hint={goLiveHint} />
        {#if pastStart}<p class="warnline">{pastStart}</p>{/if}
        {#if cutShort}<p class="warnline" id="{uid}-cut">{cutShort}</p>{/if}
      </div>
    {/if}
    <div class="decide foot" id="{uid}-foot">
      {#if !isBlock && lockLine}
        <span class="lock"><Icon name="lock" />{lockLine}</span>
      {/if}
      <span class="acts">
        {#if hold}<span class="paused" role="status">{hold}</span>{/if}
        {#if !rejectOpen}<Button small variant="ghost" class="danger" disabled={!!hold || approving} aria-expanded={false} data-act="reject" onclick={startReject}>Reject</Button>{/if}
        {#if isBlock}<Button small variant="ghost" disabled={!!hold || rejecting} aria-disabled={approving || undefined} onclick={() => !approving && decide(true)}>Save as draft</Button>{/if}
        <Button small variant="primary" disabled={!!hold || rejecting} aria-disabled={approving || undefined} aria-describedby={cutShort ? `${uid}-cut` : undefined} onclick={() => !approving && decide(false)}>{approveLabel}</Button>
      </span>
      {#if error}<p class="err" role="alert">{error}</p>{/if}
    </div>
  {/if}
</section>

<style>
  .card {
    margin-top: 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--bg);
    font-size: 13px;
    min-width: 0;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--line);
    background: var(--well);
    border-radius: 8px 8px 0 0;
  }
  .head h3 {
    margin: 0;
    min-width: 0;
    font: 600 13px/1.3 var(--font-ui);
  }
  .head h3:focus {
    outline: none;
  }
  .head h3:focus-visible {
    box-shadow: 0 0 0 3px var(--focus);
    border-radius: 4px;
  }
  .head :global(.pill svg) {
    width: 12px;
    height: 12px;
    margin-right: 3px;
    vertical-align: -2px;
  }
  .vtag {
    padding: 1px 7px;
    border: 1px solid var(--line);
    border-radius: 99px;
    font: 500 12px/1.4 var(--font-mono);
    color: var(--muted);
  }
  .grow {
    flex: 1;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 8px;
    margin: 0;
    padding: 8px 14px 10px;
    font-size: 12px;
    color: var(--muted);
  }
  /* A wrapped line ends on the dot, never starts with one. */
  .meta span:not(:last-child)::after {
    content: "·";
    margin-left: 8px;
    color: var(--faint);
  }
  .quad {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    border-top: 1px solid var(--line-soft);
    border-bottom: 1px solid var(--line);
  }
  .quad div {
    padding: 12px 14px;
    border-right: 1px solid var(--line-soft);
    min-width: 0;
  }
  .quad div:last-child {
    border-right: 0;
  }
  .quad b {
    display: block;
    font: 600 20px/1.2 var(--font-mono);
    font-variant-numeric: tabular-nums;
  }
  .quad span {
    font-size: 12px;
    color: var(--muted);
  }
  .quad .warn b {
    color: var(--warn);
  }
  .quad .add b {
    color: var(--good);
  }
  .quad .del b {
    color: var(--bad);
  }
  .quad .chg b {
    color: var(--warn);
  }
  .evo {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 2px 14px 10px;
    list-style: none;
  }
  .evo li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 8px;
    min-width: 0;
  }
  .evo-t {
    flex: 1 1 12em;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .evo-m {
    font-size: 12px;
    color: var(--muted);
  }
  .whyd {
    display: grid;
    gap: 4px;
    margin: 0;
  }
  .whyd dt {
    font: 600 12px/1.35 var(--font-ui);
    color: var(--ink);
  }
  .whyd dd {
    margin: 0 0 6px;
  }
  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .added {
    color: var(--muted);
  }

  .rv {
    border-top: 1px solid var(--line-soft);
  }
  .quad + .rv {
    border-top: 0;
  }
  .rv-h {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 10px;
    margin: 0;
    padding: 10px 14px 6px;
    font: 600 12px/1.35 var(--font-ui);
    color: var(--ink);
  }
  .cnt {
    font-weight: 400;
    color: var(--muted);
  }
  .rv-none,
  .rv-src {
    margin: 0;
    padding: 0 14px 10px;
    font-size: 13px;
    color: var(--muted);
  }
  .rv-src {
    padding-top: 4px;
    font-size: 12px;
  }
  .diff {
    display: grid;
  }
  .drow {
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr) auto;
    gap: 10px;
    align-items: baseline;
    padding: 8px 14px;
    border-top: 1px solid var(--line-soft);
  }
  .drow:first-child {
    border-top: 0;
  }
  .drow > span:nth-child(2) {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .drow .where {
    max-width: 10em;
    font: 500 11px/1.4 var(--font-mono);
    color: var(--faint);
    text-align: right;
  }
  .sign {
    font: 700 13px/1.45 var(--font-mono);
  }
  .sign.add {
    color: var(--good);
  }
  .sign.del {
    color: var(--bad);
  }
  .sign.chg {
    color: var(--warn);
  }
  s {
    color: var(--muted);
    text-decoration-color: var(--line-strong);
  }
  .rx {
    font: 500 12px/1.4 var(--font-mono);
  }
  .rv-more > summary,
  .rv-why > summary {
    cursor: pointer;
    padding: 8px 14px;
    font: 600 12px/1.35 var(--font-ui);
    color: var(--ink);
  }
  .rv-more > summary {
    color: var(--blue);
    border-top: 1px solid var(--line-soft);
  }
  .kept {
    margin: 0;
    padding: 0 14px 10px 30px;
    font-size: 12px;
    color: var(--muted);
  }
  .kept .where {
    font: inherit;
  }

  .chks {
    list-style: none;
    margin: 0;
    padding: 0 14px 10px;
    display: grid;
    gap: 2px;
  }
  .chk {
    display: grid;
    grid-template-columns: 18px minmax(0, 1fr) auto;
    gap: 8px;
    align-items: baseline;
    padding: 3px 0;
  }
  .chk > :global(svg) {
    width: 14px;
    height: 14px;
    align-self: center;
    color: var(--good);
  }
  .chk.info {
    color: var(--muted);
  }
  .dot {
    justify-self: center;
    align-self: center;
    width: 5px;
    height: 5px;
    border-radius: 99px;
    background: var(--line-strong);
  }
  .bang {
    display: grid;
    place-items: center;
    align-self: center;
    width: 15px;
    height: 15px;
    border-radius: 99px;
    border: 1.5px solid var(--warn);
    color: var(--warn);
    font: 700 10px/1 var(--font-ui);
  }
  .chk :global(.lnk) {
    white-space: nowrap;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .md {
    padding: 0 14px 12px;
    line-height: 1.55;
  }
  .md :global(p) {
    margin: 0 0 8px;
  }
  .md :global(p:last-child) {
    margin: 0;
  }
  .md :global(ul) {
    margin: 0 0 8px;
    padding-left: 18px;
  }
  .rv-why .md {
    color: var(--muted);
  }

  .rate {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding: 10px 14px;
  }
  .rv-q {
    font: 600 12px/1.3 var(--font-ui);
  }

  .reject {
    display: grid;
    gap: 8px;
    padding: 12px 14px;
    border-top: 1px solid var(--bad-line);
    background: var(--bad-bg);
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    margin-left: auto;
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 10px;
    padding: 10px 14px;
    border-top: 1px solid var(--line-soft);
    background: var(--bg);
    border-radius: 0 0 8px 8px;
  }
  .when {
    padding: 10px 14px 0;
    border-top: 1px solid var(--line-soft);
  }
  .when > :global(*) {
    max-width: 340px;
  }
  .when + .foot {
    border-top: 0;
  }
  .warnline {
    margin: 6px 0 0;
    font: 500 12px/1.45 var(--font-ui);
    color: var(--warn);
  }
  .lock {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--muted);
    align-self: center;
  }
  .lock :global(svg) {
    width: 13px;
    height: 13px;
    flex: none;
  }
  .paused {
    flex: 1 1 100%;
    font-size: 12px;
    color: var(--muted);
    text-align: right;
  }
  .card :global(.btn[aria-disabled="true"]) {
    opacity: 0.55;
    cursor: progress;
  }
  .err {
    flex-basis: 100%;
    margin: 0;
    font-size: 12px;
    font-weight: 500;
    color: var(--bad);
    text-align: right;
  }
  .done {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 10px;
    padding: 12px 14px;
    border-top: 1px solid var(--line-soft);
    background: var(--bg);
    border-radius: 0 0 8px 8px;
  }
  .done > :global(svg) {
    width: 15px;
    height: 15px;
    margin-top: 2px;
    flex: none;
    color: var(--good);
  }
  .done.bad > :global(svg) {
    color: var(--bad);
  }
  .done > span:not(.acts) {
    flex: 1 1 260px;
    line-height: 1.55;
  }
  .done .acts {
    align-self: center;
  }

  @media (max-width: 480px) {
    .quad {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .quad div:nth-child(2) {
      border-right: 0;
    }
    .quad div:nth-child(-n + 2) {
      border-bottom: 1px solid var(--line-soft);
    }
  }
  /* Phones: the decision row sticks to the bottom of the chat while the card is on screen. Not on
     a short screen, where even one stuck row hides too much of the card. */
  @media (max-width: 720px) and (min-height: 701px) {
    .foot,
    .when + .foot,
    .done {
      position: sticky;
      bottom: 0;
      z-index: 5;
      border-top: 1px solid var(--line);
      box-shadow: 0 -6px 12px -8px rgb(0 0 0 / 0.18);
    }
  }
</style>
