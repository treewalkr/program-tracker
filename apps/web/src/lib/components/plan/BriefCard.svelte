<script lang="ts">
  import { MAX_AI_BLOCK_WEEKS, MIN_BLOCK_WEEKS, NOTE_MAX, weekRangeLabel } from "@pt/shared";
  import { tick, type Snippet } from "svelte";
  import type { CoachingRuleDto, InstructionTemplateDto } from "$lib/api/types";
  import type { GoalList } from "$lib/goalList.svelte";
  import type { LedgerRow } from "$lib/generateForm";
  import type { ActiveRulesView } from "$lib/plan/rules";
  import { FOCUS_TAGS, briefHeading, ledgerFold, weekNotice, type BriefCheck, type BriefFigure, type BriefProfile, type BriefScheme, type PlanBrief } from "$lib/plan/brief";
  import { DAY_SHORT } from "$lib/clientProfile";
  import { weekdayDayMonth } from "$lib/programEdit";
  import InputDate from "$lib/ui/InputDate.svelte";
  import SelectDescribed from "$lib/ui/SelectDescribed.svelte";
  import ActiveRules from "$lib/components/ActiveRules.svelte";
  import TrainingGoalPicker from "$lib/components/TrainingGoalPicker.svelte";
  import TemplateManager from "$lib/components/plan/TemplateManager.svelte";
  import InputLedger from "$lib/components/InputLedger.svelte";
  import InputField from "$lib/ui/InputField.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import InputNote from "$lib/ui/InputNote.svelte";
  import Note from "$lib/ui/Note.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import SelectStepper from "$lib/ui/SelectStepper.svelte";
  import Skeleton from "$lib/ui/Skeleton.svelte";
  import ToggleChip from "$lib/ui/ToggleChip.svelte";

  /**
   * The brief the AI drafts from, as a card in the plan chat. Three modes, as the API's three
   * kinds of draft: a block (length, Same or A/B weeks), one week of the live program, or the
   * live program's remaining weeks (a fill). Every mode has the note, the rules and "What the AI
   * reads". Nothing is sent until Generate; once sent the card locks to a one-line summary, and a
   * newer brief below replaces it. The checks (size limit, A/B hint, the button) come from
   * `lib/plan/brief.ts`, the same rules the Generate page reads.
   */
  interface Props {
    brief: PlanBrief;
    check: BriefCheck;
    templates: InstructionTemplateDto[];
    /** "What the AI reads" rows; null while the inputs load. */
    ledger: LedgerRow[] | null;
    /** The instructions as the AI gets them (the fold under the rules). */
    preview: string;
    firstName: string;
    /** One line under the heading: what this draft writes and from what. */
    lead: string;
    /** Where the brief's evidence comes from: "from the logs", "adds to Hypertrophy Block 2 · live". */
    source: string;
    limitations?: string | null;
    /** Week mode: the block's standing direction, which this week follows. */
    standing?: string | null;
    /** Week mode: the live program's length. */
    programWeeks?: number;
    /** Week mode: the week the trainer named, when it isn't the upcoming one (the only week the API drafts). */
    askedWeek?: number | null;
    /** Fill mode: the weeks kept as they are, and the ones the AI writes. */
    kept?: number[];
    writes?: number[];
    /** open: editable; sending: Generate pressed; sent: locked (a draft came of it); superseded: a newer brief replaced it. */
    status?: "open" | "sending" | "sent" | "superseded";
    /** The inputs (rules, logs) are still loading. */
    loading?: boolean;
    /** The member's active coaching rules (`activeRulesFor`): every draft gets them, so Read rules lists them too. */
    coaching?: ActiveRulesView | null;
    /** The member, for a rule added under Read rules. */
    memberId?: string | null;
    /** A rule edited, retired, added or deleted under Read rules: the page's list follows. */
    onrulechange?: (change: { rule: CoachingRuleDto } | { deleted: string }) => void;
    /** "Save note as template": saves the note as the trainer's own rule; the card then ticks it and clears the note. */
    onsavetemplate?: (input: { name: string; content: string }) => Promise<InstructionTemplateDto>;
    /** The member's deload rule card, under the weeks. */
    deload?: Snippet;
    /** Block mode: the progression schemes to pick from (presets, then the trainer's own). */
    schemes?: BriefScheme[];
    /** Block mode: the page's training goals to pick from; absent = this role can't pick one (programs.write), so the goal only reads. */
    goals?: GoalList | null;
    /** The picker offers to add a goal (library.write). */
    goaladd?: boolean;
    /** The goal its picker shows (`briefGoalId`: the pick, else the current program's). */
    goalId?: string | null;
    /** The goal this draft plans under, by name: the block's pick, or (week, fill) the live program's. */
    goalName?: string | null;
    /** Evidence figures from the logs (e1RM change, sessions, RPE), shown under the lead. */
    evidence?: BriefFigure[];
    /** Block mode: the member's sessions a week and training days, shown read-only (the server holds a draft to them). */
    schedule?: Pick<BriefProfile, "sessionsPerWeek" | "trainingDays"> | null;
    /** Where the member's profile is edited (the schedule's "Edit profile"). */
    profileHref?: string | null;
    /** Starter lines for the note (`STARTERS`): one fills an empty note, else goes on a new line. */
    starters?: string[];
    /** Manage templates in place: edit or delete one of the trainer's own (absent = a link to Templates). */
    ontemplatesave?: (id: string, input: { name: string; content: string }) => Promise<unknown>;
    ontemplatedelete?: (id: string) => Promise<unknown>;
    ongo: () => void;
  }

  let {
    brief = $bindable(),
    check,
    templates,
    ledger,
    preview,
    firstName,
    lead,
    source,
    limitations = null,
    standing = null,
    programWeeks = 0,
    askedWeek = null,
    kept = [],
    writes = [],
    status = "open",
    loading = false,
    coaching = null,
    memberId = null,
    onrulechange,
    onsavetemplate,
    deload,
    schemes = [],
    goals = null,
    goaladd = false,
    goalId = null,
    goalName = null,
    evidence = [],
    starters = [],
    schedule = null,
    profileHref = null,
    ontemplatesave,
    ontemplatedelete,
    ongo,
  }: Props = $props();

  const uid = $props.id();
  const locked = $derived(status === "sent" || status === "superseded");
  const busy = $derived(status === "sending");
  let peek = $state(false);
  let manage = $state(false);
  const fmt = (n: number) => n.toLocaleString("en-US");
  const BLOCK_WEEKS = Array.from({ length: MAX_AI_BLOCK_WEEKS - MIN_BLOCK_WEEKS + 1 }, (_, i) => i + MIN_BLOCK_WEEKS);
  const title = $derived(briefHeading(brief, writes));
  const notice = $derived(brief.mode === "week" ? weekNotice(askedWeek, brief.targetWeek) : null);

  let tplName = $state("");
  let savingTpl = $state(false);
  let tplError = $state<string | null>(null);
  const TPL_NAME_MAX = 80;

  async function saveTemplate() {
    const name = tplName.trim();
    const content = brief.note.trim();
    if (!onsavetemplate || !name || !content) return;
    savingTpl = true;
    tplError = null;
    try {
      const tpl = await onsavetemplate({ name, content });
      brief.selected = [...brief.selected, tpl.id];
      brief.note = "";
      tplName = "";
      // The save row is gone with the note: focus the new rule's chip, switched on.
      await tick();
      document.querySelector<HTMLElement>(`[data-tpl="${CSS.escape(tpl.id)}"]`)?.focus();
    } catch (err) {
      tplError = (err as Error).message || "Not saved";
    } finally {
      savingTpl = false;
    }
  }

  function toggle(id: string) {
    brief.selected = brief.selected.includes(id) ? brief.selected.filter((s) => s !== id) : [...brief.selected, id];
  }

  const perWeek = $derived(schedule?.sessionsPerWeek ?? null);
  const dayList = $derived(schedule?.trainingDays.length ? schedule.trainingDays.map((d) => DAY_SHORT[d - 1]).join(" · ") : null);
  const schemeOptions = $derived([
    { value: "", label: "The AI picks", description: "From the logs and the block plan" },
    ...schemes.map((x) => ({ value: x.id, label: x.name, description: x.weeks })),
  ]);
  const schemeName = $derived(brief.scheme ? (schemes.find((x) => x.id === brief.scheme)?.name ?? null) : null);

  /** A starter fills an empty note, or goes on a new line under what's typed; the note takes focus. */
  async function useStarter(line: string) {
    const typed = brief.note.replace(/\s+$/, "");
    brief.note = typed ? `${typed}\n${line}` : line;
    await tick();
    document.getElementById(`${uid}-note`)?.focus();
  }

  function toggleFocus(tag: string) {
    brief.focus = brief.focus.includes(tag) ? brief.focus.filter((f) => f !== tag) : [...brief.focus, tag];
  }

  /** The locked card's one line. */
  const summary = $derived(
    [
      brief.mode === "block" ? `${brief.weeks} weeks · ${brief.choice === "alternate" ? "A/B weeks" : "same every week"}` : null,
      brief.mode === "block" && goalName ? `goal ${goalName}` : null,
      brief.mode === "block" && perWeek ? `${perWeek} sessions${schedule?.trainingDays.length ? ` · ${schedule.trainingDays.map((d) => DAY_SHORT[d - 1]).join(" ")}` : ""}` : null,
      brief.mode === "block" && brief.startsOn ? `starts ${weekdayDayMonth(brief.startsOn)}` : null,
      brief.mode === "block" && brief.focus.length ? `focus ${brief.focus.join(", ")}` : null,
      brief.mode === "block" && schemeName ? schemeName : null,
      check.rules.length ? `${check.rules.length} rule${check.rules.length === 1 ? "" : "s"}` : "no rules",
      brief.note.trim() ? `“${brief.note.trim().length > 80 ? `${brief.note.trim().slice(0, 77)}…` : brief.note.trim()}”` : "no note",
    ]
      .filter(Boolean)
      .join(" · "),
  );
</script>

<section class="brief" class:locked aria-label={title}>
  <header class="head">
    <h3 tabindex="-1">{title}</h3>
    <span class="grow"></span>
    {#if status === "sent"}
      <Pill tone="good"><Icon name="check" />Sent</Pill>
    {:else if status === "superseded"}
      <Pill>Replaced by the brief below</Pill>
    {:else}
      <span class="src">{source}</span>
    {/if}
  </header>

  {#if locked}
    <p class="locked-line">{summary}</p>
  {:else}
    <p class="lead">{lead}</p>
    {#if evidence.length}
      <dl class="evi" aria-label="From the logs">
        {#each evidence as f (f.label)}
          <div><dt>{f.label}</dt><dd class={f.tone}>{f.value}<small>{f.src}</small></dd></div>
        {/each}
      </dl>
    {/if}

    {#if brief.mode === "block"}
      <div class="sec">
        <h4>Weeks</h4>
        <div class="shape">
          <div class="len">
            <span class="lbl">Block length</span>
            <SelectStepper
              layout="count"
              label="Block length in weeks"
              values={BLOCK_WEEKS}
              value={brief.weeks}
              onchange={(v) => (brief.weeks = v)}
              disabled={busy}
            />
            <span class="unit">weeks · {MIN_BLOCK_WEEKS}–{MAX_AI_BLOCK_WEEKS}</span>
          </div>
          <Segmented
            label="Weeks"
            value={brief.choice}
            onchange={(v) => (brief.choice = v)}
            disabled={busy}
            items={[
              { value: "same", label: "Same every week" },
              { value: "alternate", label: "A/B weeks", title: "Odd weeks run routine A, even weeks routine B. The AI writes both and progresses each." },
            ]}
          />
        </div>
        {#if check.abHint}
          <div class="gap"><Note tone="warn">
            Your note mentions A/B weeks, but Weeks is set to Same every week.
            <button type="button" class="linkish" onclick={() => (brief.choice = "alternate")}>Turn on A/B weeks</button>
          </Note></div>
        {/if}
        <div class="sched" role="group" aria-labelledby="{uid}-sched">
          <div class="sched-h">
            <span id="{uid}-sched">From {firstName}'s profile</span>
            {#if profileHref}<a class="linkish" href={profileHref}>Edit profile</a>{/if}
          </div>
          <dl>
            <div><dt>Sessions a week</dt><dd class:unset={!perWeek}>{perWeek ?? "Not set"}</dd></div>
            <div><dt>Training days</dt><dd class:unset={!dayList}>{dayList ?? "Not set"}</dd></div>
          </dl>
        </div>
        <div class="shape">
          <div class="start"><InputDate label="Starts" bind:value={brief.startsOn} mondayOnly disabled={busy} hint="Approving carries it to Plans to start." /></div>
          <div class="scheme">
            <SelectDescribed label="Progression scheme" options={schemeOptions} value={brief.scheme ?? ""} onchange={(v) => (brief.scheme = v || null)} disabled={busy} />
          </div>
        </div>
      </div>
    {:else if brief.mode === "week"}
      <div class="sec">
        <h4>Week</h4>
        {#if brief.targetWeek}
          <div class="len">
            <span class="lbl">Week to draft</span>
            <b class="fixed">Week {brief.targetWeek}</b>
            <span class="unit">of {programWeeks} · the upcoming week</span>
          </div>
        {/if}
        {#if notice}<Note tone="warn">{notice}</Note>{/if}
      </div>
    {:else if brief.mode === "fill" && kept.length}
      <div class="sec">
        <p class="kept"><Icon name="lock" />{weekRangeLabel(kept)} stay{kept.length === 1 ? "s" : ""} exactly as {kept.length === 1 ? "it is" : "they are"}: yours or logged.</p>
      </div>
    {/if}

    {#if deload}
      <div class="sec">{@render deload()}</div>
    {/if}

    <div class="sec">
      <h4>Focus and direction</h4>
      {#if brief.mode === "block" && goals}
        <div class="goal">
          <TrainingGoalPicker {goals} value={goalId} currentName={goalName} onchange={(v) => (brief.goalId = v)} canAdd={goaladd} disabled={busy} />
        </div>
      {:else if goalName}
        <p class="standing"><strong>Training goal</strong> · {goalName}</p>
      {/if}
      {#if brief.mode === "block"}
        <div class="focus" role="group" aria-labelledby="{uid}-focus">
          <span class="lbl" id="{uid}-focus">Focus</span>
          {#each FOCUS_TAGS as tag (tag)}
            <ToggleChip on={brief.focus.includes(tag)} disabled={busy} onclick={() => toggleFocus(tag)}>
              {#if brief.focus.includes(tag)}<Icon name="check" />{/if}{tag}
            </ToggleChip>
          {/each}
        </div>
      {/if}
      {#if starters.length && !busy}
        <div class="starters" role="group" aria-label="Starters for the note">
          {#each starters as line (line)}
            <button type="button" class="starter" onclick={() => useStarter(line)}>{line}</button>
          {/each}
        </div>
      {/if}
      <InputNote
        id="{uid}-note"
        label="Anything else"
        bind:value={brief.note}
        rows={2}
        maxRows={8}
        maxlength={NOTE_MAX}
        countFrom={Math.round(NOTE_MAX * 0.9)}
        disabled={busy}
        placeholder={brief.mode === "block" ? "Like “no barbell on Fridays” or “she travels in week 3”" : "Like “hold loads flat” or “a session was missed, spread its volume”"}
      />
      {#if brief.mode === "week" && standing}
        <p class="standing"><strong>Block direction</strong> · {standing}</p>
      {:else if brief.mode === "block"}
        <label class="check" class:on={brief.keep}>
          <input type="checkbox" bind:checked={brief.keep} disabled={busy} />Keep this as the block's direction for later changes
        </label>
      {/if}
      {#if check.request.directionTooLong}
        <div class="gap"><Note tone="bad">A block direction is limited to 500 characters. Shorten it or untick Keep.</Note></div>
      {/if}
      {#if onsavetemplate && brief.note.trim()}
        <div class="save-tpl">
          <div class="tpl-name">
            <InputField label="Template name" hideLabel maxlength={TPL_NAME_MAX} placeholder="Template name, e.g. ‘Deload policy’" bind:value={tplName} disabled={busy || savingTpl} />
          </div>
          <Button small disabled={busy || savingTpl || !tplName.trim()} onclick={saveTemplate}>{savingTpl ? "Saving…" : "Save note as template"}</Button>
          {#if tplError}<span class="err" role="alert">{tplError}</span>{/if}
        </div>
      {/if}

      <div class="rules-h">
        <span class="lbl" id="{uid}-rules">Rules to follow</span>
        {#if check.meter.show}
          <span class="meter" class:over={check.meter.over}>
            <span class="split">note {fmt(check.meter.split.note)} · rules {fmt(check.meter.split.rules)}</span>
            <span class="fig">{fmt(check.meter.used)} / {fmt(check.meter.max)}</span>
          </span>
        {/if}
      </div>
      {#if loading}
        <div class="rules" aria-hidden="true">
          {#each [118, 184, 140, 128, 126, 152] as w, i (i)}<Skeleton shape="round" h="28px" w={`${w}px`} />{/each}
        </div>
      {:else}
        <div class="rules" role="group" aria-labelledby="{uid}-rules">
          {#each templates as t (t.id)}
            <ToggleChip on={brief.selected.includes(t.id)} data-tpl={t.id} title={t.content} disabled={busy} onclick={() => toggle(t.id)}>
              {#if brief.selected.includes(t.id)}<Icon name="check" />{/if}
              {t.name}
              {#if check.meter.over}<span class="sz">{fmt(t.content.length)}</span>{/if}
            </ToggleChip>
          {/each}
          <button type="button" class="linkish" aria-expanded={peek} onclick={() => (peek = !peek)}>{peek ? "Hide rules" : "Read rules"}</button>
          {#if ontemplatesave && ontemplatedelete}
            <button type="button" class="linkish" aria-expanded={manage} aria-controls="{uid}-tman" onclick={() => (manage = !manage)}>{manage ? "Hide templates" : "Manage templates"}</button>
          {:else}
            <a class="linkish" href="/templates">Manage templates</a>
          {/if}
        </div>
        {#if onsavetemplate && templates.every((t) => t.id.startsWith("builtin:"))}<p class="muted own-hint">Write a note above and save it as your own rule.</p>{/if}
      {/if}
      {#if check.meter.over}
        {@const noteCounts = !(brief.mode === "block" && brief.keep)}
        {@const canCut = noteCounts && check.meter.overBy <= check.meter.split.note}
        <div class="gap">
          <Note tone="bad" role="status">
            {noteCounts ? "The note and rules come to" : "The rules come to"} <span class="fig">{fmt(check.meter.used)}</span> characters; the AI reads up to <span class="fig">{fmt(check.meter.max)}</span>.
            {#if check.meter.fixRule}
              {@const fix = check.meter.fixRule}
              <button type="button" class="linkish" onclick={() => (brief.selected = brief.selected.filter((s) => s !== fix.id))}>Turn off “{fix.name}”</button>{#if canCut}&#32;or cut <span class="fig">{fmt(check.meter.overBy)}</span> from the note.{/if}
            {:else}
              Turn off a rule{#if canCut}&#32;or cut <span class="fig">{fmt(check.meter.overBy)}</span> from the note{/if}.
            {/if}
          </Note>
        </div>
      {/if}
      {#if manage && ontemplatesave && ontemplatedelete}
        <div id="{uid}-tman">
          <TemplateManager templates={templates.filter((t) => !t.id.startsWith("builtin:"))} onsave={ontemplatesave} ondelete={ontemplatedelete} />
        </div>
      {/if}
      {#if peek}
        <div class="peek">
          {#each check.rules as t (t.id)}
            <div><strong>{t.name}</strong><p>{t.content}</p></div>
          {:else}
            <p class="muted">No rules on.</p>
          {/each}
          {#if coaching}
            {#if coaching.count}<p class="always">Every draft for {firstName} also gets these, ticked or not:</p>{/if}
            <ActiveRules all={coaching.all} member={coaching.member} left={coaching.left} name={firstName} clientId={memberId} onchange={onrulechange} />
          {/if}
        </div>
      {/if}
      {#if limitations}
        <div class="gap"><Note tone="bad"><Icon name="lock" />{firstName}'s limitations always apply, whatever the brief says: “{limitations}”</Note></div>
      {/if}
      <details class="fold">
        <summary><Icon name="chevron" />Your instructions as the AI gets them</summary>
        <pre class="merged">{preview}</pre>
      </details>
    </div>

    <details class="sec reads">
      <summary>
        <Icon name="chevron" />
        <h4>What the AI reads</h4>
        {#if ledger}<span class="muted">{ledgerFold(ledger)}</span>{:else}<Skeleton shape="line" h="11px" w="140px" />{/if}
      </summary>
      <div class="ledger">
        {#if ledger}<InputLedger rows={ledger} compact />{/if}
      </div>
    </details>

    <footer class="foot">
      <span class="wait"><Icon name="timer" />{check.wait} · every week arrives at once</span>
      <span class="grow"></span>
      {#if check.blocked}<span class="why" id="{uid}-why">{check.blocked}</span>{/if}
      <Button variant="primary" disabled={!!check.blocked || busy || loading} aria-describedby={check.blocked ? `${uid}-why` : undefined} onclick={ongo}>
        {#snippet icon()}<Icon name="sparkle" />{/snippet}
        {busy ? "Starting…" : check.go}
      </Button>
    </footer>
  {/if}
</section>

<style>
  .brief {
    margin-top: 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--bg);
    font-size: 13px;
    min-width: 0;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--line);
    background: var(--well);
    border-radius: 8px 8px 0 0;
  }
  .locked .head {
    border-radius: 8px 8px 0 0;
  }
  .head h3 {
    margin: 0;
    font: 600 14px/1.3 var(--font-ui);
  }
  /* Focused by the page when the brief opens: a starting point, not a control. */
  .head h3:focus {
    outline: none;
  }
  .head :global(.pill svg) {
    width: 12px;
    height: 12px;
    margin-right: 3px;
    vertical-align: -2px;
  }
  .grow {
    flex: 1;
  }
  .src {
    color: var(--muted);
    font-size: 12px;
    text-align: right;
  }
  .lead,
  .locked-line {
    margin: 0;
    padding: 12px 14px;
    color: var(--muted);
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .lead {
    border-bottom: 1px solid var(--line-soft);
  }
  .sec {
    padding: 12px 14px 14px;
    border-bottom: 1px solid var(--line-soft);
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  h4 {
    margin: 0;
    font: 600 13px/1.3 var(--font-ui);
  }
  .shape {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px 18px;
  }
  .len {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .lbl {
    font: 500 12px/1.3 var(--font-ui);
    color: var(--ink);
  }
  .unit {
    color: var(--muted);
    font-size: 12px;
  }
  .fixed {
    font: 600 13px/1.3 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }
  .kept {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--muted);
  }
  .kept :global(svg),
  .wait :global(svg) {
    width: 13px;
    height: 13px;
    flex: none;
  }
  .standing {
    margin: 0;
    color: var(--muted);
  }
  .evi {
    margin: 0;
    padding: 10px 14px;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
    gap: 8px 16px;
    border-bottom: 1px solid var(--line-soft);
  }
  .evi div {
    min-width: 0;
  }
  .evi dt {
    font-size: 12px;
    color: var(--muted);
  }
  .evi dd {
    margin: 2px 0 0;
    font: 600 15px/1.3 var(--font-ui);
    font-variant-numeric: tabular-nums;
    display: grid;
  }
  .evi dd.good {
    color: var(--good);
  }
  .evi dd.bad {
    color: var(--bad);
  }
  .evi small {
    font: 400 12px/1.35 var(--font-ui);
    color: var(--muted);
  }
  /* The schedule is the profile's: read-only figures, quieter than the inputs around them. */
  .sched {
    display: grid;
    gap: 6px;
    padding: 8px 12px;
    border-radius: 6px;
    background: var(--well);
  }
  .sched-h {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 12px;
    color: var(--muted);
  }
  .sched dl {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
  }
  .sched dl div {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .sched dt {
    font: 500 12px/1.3 var(--font-ui);
    color: var(--ink);
  }
  .sched dd {
    margin: 0;
    font: 600 13px/1.3 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }
  .sched dd.unset {
    font-weight: 400;
    color: var(--muted);
  }
  /* A phone's 40px link (set below) keeps its touch height without stretching the band. */
  @media (max-width: 720px), (pointer: coarse) {
    .sched .linkish {
      display: inline-flex;
      align-items: center;
      margin-block: -10px;
    }
  }
  .start {
    /* Room for the whole date beside its "Mon 7 Dec · in 5 days" readout; narrower, it wraps under. */
    flex: 1 1 340px;
    min-width: 0;
    max-width: 380px;
  }
  .scheme {
    flex: 1 1 220px;
    min-width: 0;
    display: grid;
    gap: 4px;
  }
  .goal {
    max-width: 340px;
  }
  .focus {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .focus .lbl {
    margin-right: 4px;
  }
  .focus :global(.tchip svg) {
    width: 12px;
    height: 12px;
  }
  .starters {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .starter {
    appearance: none;
    min-height: 32px;
    padding: 6px 12px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--bg);
    color: var(--ink);
    font: 400 13px/1.35 var(--font-ui);
    text-align: left;
    cursor: pointer;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .starter:hover {
    background: var(--well);
  }
  .starter:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
  }
  .check {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--muted);
    cursor: pointer;
    min-height: 28px;
  }
  .check.on {
    color: var(--ink);
  }
  .rules-h {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 6px 12px;
    margin-top: 2px;
  }
  .meter {
    margin-left: auto;
    display: inline-flex;
    gap: 8px;
    color: var(--muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .meter.over .fig {
    color: var(--bad);
    font-weight: 600;
  }
  .rules {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .rules :global(.tchip svg) {
    width: 12px;
    height: 12px;
  }
  .sz {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    margin-left: 4px;
  }
  .linkish {
    appearance: none;
    background: none;
    border: 0;
    padding: 4px 2px;
    color: var(--blue);
    font: 500 12px/1.3 var(--font-ui);
    cursor: pointer;
    text-decoration: none;
  }
  .linkish:hover {
    text-decoration: underline;
  }
  .linkish:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--focus);
    border-radius: 4px;
  }
  .fig {
    font-variant-numeric: tabular-nums;
  }
  .peek {
    display: grid;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--line-soft);
    border-radius: 6px;
    background: var(--well);
  }
  .own-hint {
    margin: 0;
    font-size: 12px;
  }
  .always {
    margin: 4px 0 0;
    color: var(--muted);
  }
  .save-tpl {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .tpl-name {
    flex: 1 1 180px;
    min-width: 0;
  }
  .err {
    font-size: 12px;
    font-weight: 500;
    color: var(--bad);
  }
  .peek p {
    margin: 2px 0 0;
    color: var(--muted);
    white-space: pre-wrap;
  }
  .muted {
    color: var(--muted);
    font-weight: 400;
  }
  .gap :global(.note) {
    margin: 0;
  }
  .gap :global(.note svg) {
    width: 12px;
    height: 12px;
    margin-right: 4px;
    vertical-align: -1px;
  }
  details summary {
    list-style: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  details summary::-webkit-details-marker {
    display: none;
  }
  details summary :global(svg) {
    width: 12px;
    height: 12px;
    flex: none;
    rotate: -90deg;
    transition: rotate 0.15s ease;
  }
  details[open] > summary :global(svg) {
    rotate: 0deg;
  }
  .fold summary {
    color: var(--muted);
    font-size: 12px;
    min-height: 28px;
  }
  .merged {
    margin: 6px 0 0;
    padding: 10px 12px;
    border: 1px solid var(--line-soft);
    border-radius: 6px;
    background: var(--well);
    font: 12px/1.5 var(--font-mono);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 260px;
    overflow-y: auto;
  }
  .reads summary {
    min-height: 28px;
    flex-wrap: wrap;
  }
  .reads summary h4 {
    display: inline;
  }
  .ledger {
    padding-top: 4px;
  }
  .foot {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
    padding: 10px 14px;
  }
  .wait {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--muted);
    font-size: 12px;
  }
  .why {
    color: var(--bad);
    font-size: 12px;
    flex: 1 1 200px;
    text-align: right;
  }
  @media (max-width: 720px), (pointer: coarse) {
    .starter {
      min-height: 40px;
    }
    .linkish {
      min-height: 40px;
    }
    .check,
    .fold summary,
    .reads summary {
      min-height: 40px;
    }
  }
  @media (max-width: 520px) {
    .foot :global(.btn) {
      flex: 1 1 100%;
      justify-content: center;
    }
    .why {
      text-align: left;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    details summary :global(svg) {
      transition: none;
    }
  }
</style>
