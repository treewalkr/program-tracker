<script lang="ts">
  import type { GenerationDto } from "$lib/api/types";
  import { shortReason } from "$lib/generationWatch.svelte";
  import Button from "$lib/ui/Button.svelte";
  import GeneratingState from "$lib/ui/GeneratingState.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import DraftCardFace from "./DraftCardFace.svelte";
  import { modelName } from "./ModelMenu.svelte";

  /**
   * One AI draft in the plan chat: a block, a week or a fill, from its brief. A button opens it in
   * the canvas beside the chat; the week cells fill once the draft is written (the draft arrives
   * whole, not week by week). While it is written it carries the progress (elapsed time, model,
   * Cancel); a failed draft says so and offers Try again. The card follows the draft's newest
   * version, so it says v2 once a change is built.
   */
  interface Props {
    /** The first version (the brief's draft): its status drives the card. */
    generation: GenerationDto;
    /** The newest version in its chain (the one the canvas opens on). */
    latest: GenerationDto;
    version: number;
    /** "Hypertrophy Block 2", when the draft adds to a live program. */
    programName?: string | null;
    /** Week numbers the draft writes, known before it lands (from the brief); the draft's own once it does. */
    weeks?: number[];
    /** The canvas shows this draft now. */
    open?: boolean;
    providerLabel?: string;
    cancelling?: boolean;
    onopen?: () => void;
    oncancel?: () => void;
    /** Failed: run the same brief again (absent when this page no longer holds it). */
    onretry?: () => void;
    /** Failed: open a fresh brief. */
    onbrief?: () => void;
    /** A provider error: the stronger model to retry with ("DeepSeek V4 Pro"), and the retry. */
    stronger?: string | null;
    onstronger?: () => void;
  }

  let {
    generation: g,
    latest,
    version,
    programName = null,
    weeks = [],
    open = false,
    providerLabel = "",
    cancelling = false,
    onopen,
    oncancel,
    onretry,
    onbrief,
    stronger = null,
    onstronger,
  }: Props = $props();

  const writing = $derived(g.status === "pending");
  const failed = $derived(g.status === "failed_provider" || g.status === "failed_validation");
  const cancelled = $derived(g.status === "cancelled");
  const ready = $derived(!!latest.draft && !writing && !failed && !cancelled);
  const draftWeeks = $derived(latest.draft?.weeks.map((w) => w.week) ?? []);
  const cells = $derived(draftWeeks.length ? draftWeeks : weeks);
  const sessions = $derived(latest.draft?.weeks[0]?.sessions.length ?? null);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const range = $derived(cells.length > 1 ? `Weeks ${cells[0]}–${cells[cells.length - 1]}` : cells.length ? `Week ${cells[0]}` : "");
  const title = $derived(
    latest.draft?.name ??
      (g.kind === "week" ? `Week ${g.targetWeek ?? ""} draft`.replace("  ", " ") : g.kind === "fill" ? "Fill draft" : "Block draft"),
  );
  const meta = $derived(
    [
      g.kind === "block" ? (cells.length ? plural(cells.length, "week") : null) : range,
      g.kind !== "block" && programName ? `adds to ${programName}` : null,
      g.kind === "block" && sessions ? plural(sessions, "session") : null,
      ready ? `v${version}` : null,
      // The examples the AI was shown, credited as the review credits them.
      ready && latest.exampleProgramIds.length ? `shaped by ${plural(latest.exampleProgramIds.length, "example program")}` : null,
      latest.status === "approved" ? "approved" : null,
    ]
      .filter(Boolean)
      .join(" · "),
  );
  const what = $derived(g.kind === "week" ? `Writing week ${g.targetWeek ?? ""}…` : g.kind === "fill" ? `Writing ${range.toLowerCase() || "the weeks"}…` : `Writing ${cells.length ? plural(cells.length, "week") : "the block"}…`);
</script>

<DraftCardFace
  {title}
  meta={failed ? "Didn't finish" : cancelled ? "Cancelled · nothing was saved" : meta}
  icon={failed ? "x" : "layers"}
  go={ready ? (open ? "Open beside" : "Open") : null}
  pressed={open}
  {open}
  off={failed || cancelled}
  cells={cells.map((w) => ({ label: `W${w}`, done: ready, wait: writing }))}
  cellsLabel={ready ? `${plural(cells.length, "week")} written` : writing ? `${plural(cells.length, "week")} being written` : "No weeks written"}
  {onopen}
>
  {#if writing}
    <div class="prog">
      <GeneratingState
        startedAt={g.createdAt}
        {providerLabel}
        model={modelName(g.model)}
        title={what}
        note="You can leave this chat. The draft is written on the server, every week at once, and waits here for your review."
      />
      <div><Button small onclick={() => oncancel?.()} disabled={cancelling}>{cancelling ? "Cancelling…" : "Cancel generation"}</Button></div>
    </div>
  {:else if failed}
    <div class="fail">
      <div class="rows">
        <div><span>Why</span><b>{shortReason(g.error) ?? (g.status === "failed_validation" ? "The draft failed the checks" : "Provider error")}</b></div>
        <div><span>Model</span><b>{providerLabel ? `${providerLabel} · ` : ""}{modelName(g.model)}</b></div>
        <div><span>Saved</span><b>nothing</b></div>
      </div>
      <div class="foot">
        <Pill tone="bad">{g.status === "failed_validation" ? "failed the checks" : "provider error"}</Pill>
        <span class="grow"></span>
        {#if onbrief}<Button small variant="ghost" onclick={onbrief}>Change the brief</Button>{/if}
        {#if stronger && onstronger && g.status === "failed_provider"}<Button small onclick={onstronger}>Retry with {stronger}</Button>{/if}
        {#if onretry}<Button small variant="primary" onclick={onretry}>Try again</Button>{/if}
      </div>
    </div>
  {/if}
</DraftCardFace>

<style>
  .prog {
    display: grid;
    gap: 12px;
    padding: 12px 14px 14px;
    border-top: 1px solid var(--line-soft);
    background: var(--well);
  }
  .prog :global(.title) {
    font-size: 14px;
  }
  .fail {
    border-top: 1px solid var(--line-soft);
  }
  .rows {
    display: grid;
    padding: 6px 14px;
  }
  .rows > div {
    display: flex;
    gap: 12px;
    justify-content: space-between;
    padding: 5px 0;
    border-bottom: 1px solid var(--line-soft);
    font-size: 13px;
  }
  .rows > div:last-child {
    border-bottom: 0;
  }
  .rows span {
    color: var(--muted);
    flex: none;
  }
  .rows b {
    font-weight: 500;
    text-align: right;
    overflow-wrap: anywhere;
  }
  .foot {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 14px;
    border-top: 1px solid var(--line-soft);
  }
  .grow {
    flex: 1;
  }
</style>
