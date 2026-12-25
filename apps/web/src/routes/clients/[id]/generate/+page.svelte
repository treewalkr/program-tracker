<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { featureOn } from "$lib/access";
  import { aiScreenRedirect, failedDraftAction } from "$lib/featureGates";
  import { api } from "$lib/api";
  import { periodContextLine } from "$lib/plan/brief";
  import { blockLength, DEFAULT_PROVIDER_ID, INSTRUCTION_PRESETS, MAX_AI_BLOCK_WEEKS, MIN_BLOCK_WEEKS, NOTE_MAX, fillLockedWeeks, localDateOf, loggedWeeks, mentionsAlternating, profileOn, selectExamples, weekRangeLabel, type HrZone, type SignalProgram, type WeeksChoice } from "@pt/shared";
  import type { ClientDto, DraftEditResultDto, ExerciseDto, GenerationDto, InstructionTemplateDto, ProgramDto, ProgramExampleDto, ProgramPhasingDto, ProviderDto, SessionLogDto, TrainingGoalDto } from "$lib/api/types";
  import { generationPhase, isLivePending } from "$lib/generation";
  import { effectivePreferences } from "$lib/preferences";
  import {
    briefMeter,
    composeRequest,
    defaultBlockWeeks,
    defaultWeeksChoice,
    estimatedWaitSeconds,
    waitLabel,
    generateSubtitle,
    generateTitle,
    instructionsPreview,
    ledgerRows,
    pendingProgram,
    approvedDraftVersion,
    recentLogCount,
    starterMode,
    STARTERS,
    summaryLine,
  } from "$lib/generateForm";
  import DraftReview from "$lib/components/DraftReview.svelte";
  import DraftBanner from "$lib/components/DraftBanner.svelte";
  import ToggleChip from "$lib/ui/ToggleChip.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import Note from "$lib/ui/Note.svelte";
  import InputField from "$lib/ui/InputField.svelte";
  import InputUnit from "$lib/ui/InputUnit.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Button from "$lib/ui/Button.svelte";
  import PageHead from "$lib/ui/PageHead.svelte";
  import Panel from "$lib/ui/Panel.svelte";
  import ModelSettings from "$lib/components/ModelSettings.svelte";
  import InputLedger from "$lib/components/InputLedger.svelte";
  import TrainingGoalPicker from "$lib/components/TrainingGoalPicker.svelte";
  import { roleEntries } from "$lib/roleGates";
  import SkeletonHead from "$lib/ui/SkeletonHead.svelte";
  import SkeletonPanel from "$lib/ui/SkeletonPanel.svelte";
  import Skeleton from "$lib/ui/Skeleton.svelte";
  import ClientLoadError from "$lib/components/ClientLoadError.svelte";
  import GeneratingState from "$lib/ui/GeneratingState.svelte";
  import StartDateDialog from "$lib/components/StartDateDialog.svelte";
  import { askNotifyPermission, generationWatch } from "$lib/draftWatch";
  import { shortReason } from "$lib/generationWatch.svelte";
  import { generateBriefKey, initialBrief, readGenerateBrief, saveGenerateBrief, clearGenerateBrief } from "$lib/generateBrief";
  import LeaveGuard from "$lib/ui/LeaveGuard.svelte";
  import type { OldScreenData } from "$lib/oldScreenLoad";
  import { createLeaveGuard } from "$lib/leaveGuard.svelte";

  /** What the route's load read in plan chat only, when it kept this page (an archived member, a template). */
  let { data }: { data: OldScreenData } = $props();
  const id = $derived(page.params.id ?? "");
  /** Arrived from "Watch progress": a generation is running, so the skeleton takes its shape. */
  const watching = page.url.searchParams.has("watch");
  /** The ledger's inputs, shown while the form loads. */
  const LEDGER_KEYS = ["Profile", "Limitations", "Program", "Training logs", "Block plan", "Templates", "Learned preferences", "Example programs"];

  let client = $state<ClientDto | null>(null);
  /** First load failed before the client arrived (e.g. 404): show that, not an endless skeleton. */
  let loadError = $state<unknown>(null);
  const onLoadError = (e: unknown) => {
    if (client !== null) throw e;
    loadError = e;
  };
  let current = $state<ProgramDto | null>(null);
  let catalogById = $state(new Map<string, ExerciseDto>());
  let providers = $state<ProviderDto[]>([]);
  let providerId = $state<string>(DEFAULT_PROVIDER_ID);
  let model = $state("");
  let effort = $state("");
  const provider = $derived(providers.find((p) => p.id === providerId) ?? null);
  /** The trainer's goals; null = they couldn't be read (the block then keeps the current program's goal). */
  let goals = $state<TrainingGoalDto[] | null>(null);
  /** The new block's goal: the current program's until the trainer picks another. */
  let goalId = $state<string | null>(null);
  const roles = $derived(roleEntries(page.data.session));
  async function addGoal(name: string) {
    const created = await api.createTrainingGoal(name);
    goals = [...(goals ?? []), created];
    return created;
  }
  let instructions = $state("");
  let keep = $state(false);
  let peek = $state(false);
  let programs = $state<ProgramDto[]>([]);
  let logs = $state<SessionLogDto[]>([]);
  let pending = $state<ProgramDto | null>(null);
  let activated = $state<ProgramDto | null>(null);
  let activating = $state(false);
  let activateError = $state<string | null>(null);
  /** Why approve was refused (e.g. a fill drafted before the program changed) — shown for that version only. */
  let approveError = $state<{ id: string; message: string } | null>(null);
  let rejectError = $state<{ id: string; message: string } | null>(null);
  let textareaEl = $state<HTMLTextAreaElement | null>(null);
  let weekMode = $state<number | null>(null);
  /** Block drafts: how many weeks, and same every week or A/B (the setting decides, not the note). */
  let blockWeeks = $state(4);
  let weeksChoice = $state<WeeksChoice>("same");
  const blockWeeksValid = $derived(Number.isInteger(blockWeeks) && blockWeeks >= MIN_BLOCK_WEEKS && blockWeeks <= MAX_AI_BLOCK_WEEKS);
  /** The note asks for A/B weeks while the setting says same every week: offer the switch. */
  /** Fill with AI (?fill=<programId>): the program whose remaining weeks the AI writes. */
  let fillTarget = $state<ProgramDto | null>(null);
  /** Weeks the fill keeps (the trainer's and logged ones) and the weeks it writes. */
  const fillKept = $derived(fillTarget ? fillLockedWeeks(fillTarget.weeks, loggedWeeks(fillTarget as unknown as SignalProgram, logs)) : []);
  const fillWrites = $derived(fillTarget ? fillTarget.weeks.map((w) => w.week).filter((w) => !fillKept.includes(w)) : []);
  const fillTooLong = $derived(fillTarget !== null && fillTarget.weeks.length > MAX_AI_BLOCK_WEEKS);
  const abHint = $derived(!weekMode && !fillTarget && weeksChoice === "same" && mentionsAlternating(instructions));
  const waitSeconds = $derived(estimatedWaitSeconds(providerId, weekMode ? 1 : fillTarget ? fillWrites.length : blockWeeks));
  /** Built-in rules first (read-only, ids `builtin:<key>`), then the trainer's own. */
  const BUILTIN_TEMPLATES: InstructionTemplateDto[] = INSTRUCTION_PRESETS.map((p) => ({
    id: `builtin:${p.key}`,
    name: p.name,
    content: p.content,
    updatedAt: "",
  }));
  let own = $state<InstructionTemplateDto[]>([]);
  const templates = $derived([...BUILTIN_TEMPLATES, ...own]);
  let learned = $state<string | null>(null);
  let periodContext = $state<string | null>(null);
  let selected = $state<string[]>([]);
  let tplName = $state("");
  let savingTpl = $state(false);
  let phase = $state<"form" | "generating" | "review" | "failed">("form");
  let failReason = $state<string | null>(null);
  let cancelling = $state(false);
  let cancelledNote = $state<"block" | "revision" | null>(null);
  let gen = $state<GenerationDto | null>(null);
  let allGens = $state<GenerationDto[]>([]);
  let examples = $state<ProgramExampleDto[]>([]);
  let newProgram = $state<ProgramDto | null>(null);
  let approving = $state(false);
  let rejecting = $state(false);
  let startedAtIso = $state("");
  /** The brief and rules persist per client (sessionStorage) once restored, so a detour and Back keep them. */
  const briefKey = $derived(generateBriefKey(id));
  let briefReady = $state(false);
  let briefHandoff = "";
  const briefSnapshot = $derived(JSON.stringify({ instructions, selected }));
  /** The brief as last sent; a failed or cancelled draft forgets it, so the brief counts as unsent again. */
  let sentBrief = $state<string | null>(null);
  const briefSent = $derived(sentBrief !== null && sentBrief === briefSnapshot);

  $effect(() => {
    if (!briefReady) return;
    if (briefSent) clearGenerateBrief(briefKey);
    else saveGenerateBrief(briefKey, { instructions, selected: [...selected], handoff: briefHandoff });
  });

  const guard = createLeaveGuard({
    // only an unsent brief on the form; once Generate starts the page is in another phase
    dirty: () => briefReady && phase === "form" && instructions.trim() !== "" && !briefSent,
    prompt: () => ({
      title: "Leave this brief?",
      body: "It isn't sent yet. Your brief and rules stay on this device and come back when you return to Generate for this member.",
      leaveLabel: "Leave, keep brief",
      danger: false,
    }),
  });

  /** The running draft this page waits on (follow); a newer start or a cancel drops it. */
  let followed: string | null = null;

  function stopPolling() {
    followed = null;
  }

  /** Wait for a draft this page didn't start (refresh, Watch progress) on the app watcher's poll — one poller, slowed while hidden. */
  async function startPolling(genId: string) {
    followed = genId;
    const row = await generationWatch.follow(genId, { clientId: id, clientName: client?.name ?? "" });
    if (followed !== genId) return;
    followed = null;
    if (!row) {
      reset();
      return;
    }
    gen = row;
    allGens = allGens.map((g) => (g.id === row.id ? row : g));
    if (row.status === "cancelled") {
      onGenerationCancelled(row);
      return;
    }
    const nextPhase = generationPhase(row);
    if (nextPhase === "generating") return;
    if (nextPhase === "failed") sentBrief = null;
    await restLoaded.catch(() => {}); // the review needs the catalog and examples (a load error shows on its own)
    if (followed !== null || gen?.id !== row.id) return; // a new draft started meanwhile
    if (nextPhase === "failed") failReason = row.error ?? null;
    phase = nextPhase;
  }

  function onGenerationCancelled(row: GenerationDto) {
    stopPolling();
    const parent = row.parentGenerationId
      ? allGens.find((g) => g.id === row.parentGenerationId && g.draft) ?? null
      : null;
    if (parent) {
      gen = parent;
      phase = "review";
      cancelledNote = "revision";
    } else {
      gen = row;
      phase = "form";
      cancelledNote = "block";
      sentBrief = null;
    }
  }

  async function cancelRunning() {
    if (cancelling) return;
    cancelling = true;
    try {
      let target = gen?.status === "pending" ? gen : null;
      if (!target) {
        const gens = await api.generations(id);
        allGens = gens;
        target = gens.find((g) => isLivePending(g)) ?? null;
      }
      if (!target) {
        return;
      }
      const row = await api.cancelGeneration(target.id);
      if (allGens.some((g) => g.id === row.id)) {
        allGens = allGens.map((g) => (g.id === row.id ? row : g));
      } else {
        allGens = [row, ...allGens];
      }
      onGenerationCancelled(row);
    } catch {
      // swallow error, held POST / poll drives phase
    } finally {
      cancelling = false;
    }
  }

  onDestroy(() => {
    stopPolling();
  });

  const selectedTemplates = $derived(
    selected.map((id) => templates.find((t) => t.id === id)).filter((t) => t !== undefined)
  );
  /** The generate body: templates first, then the note — or the note as the block direction when "Keep" is ticked. */
  const request = $derived(composeRequest({ note: instructions, keep: keep && !fillTarget, weekMode, templates: selectedTemplates }));
  /** The brief against the AI's limit — the note counts unless it goes as the block direction. */
  /** The goal this draft plans under, by name: a fill's and a week's program has it already. */
  const goalName = $derived(
    fillTarget
      ? fillTarget.goalName
      : weekMode || goalId === (current?.goalId ?? null)
        ? (current?.goalName ?? null)
        : (goals?.find((g) => g.id === goalId)?.name ?? null)
  );
  const noteAsDirection = $derived(keep && !fillTarget && !weekMode);
  const meter = $derived(briefMeter({ instructions: request.instructions, note: instructions, keep: noteAsDirection, templates: selectedTemplates }));
  const fmt = (n: number) => n.toLocaleString("en-US");
  const recentLogs = $derived(recentLogCount(logs));

  const draftName = (ex: { exerciseId?: string; exerciseName?: string }) =>
    ex.exerciseName ?? "";

  const plannedWeeks = $derived((current && blockLength(current)) || 4);
  async function start() {
    // A new draft: drop the cancelled/failed row so its age and model don't show on this one.
    stopPolling();
    gen = null;
    failReason = null;
    activated = null;
    activateError = null;
    startedAtIso = new Date().toISOString();
    sentBrief = briefSnapshot;
    phase = "generating";
    cancelledNote = null;
    askNotifyPermission();
    try {
      const draftRequest: Promise<GenerationDto> = fillTarget
        ? api.fillProgram({
            clientId: id,
            programId: fillTarget.id,
            providerId,
            model: model || undefined,
            effort: effort || undefined,
            instructions: request.instructions || undefined,
          })
        : api.generate({
        clientId: id,
        basedOnProgramId: current?.id ?? null,
        targetWeek: weekMode ?? undefined,
        plannedWeeks: weekMode ? undefined : blockWeeks,
        alternate: weekMode ? undefined : weeksChoice === "alternate",
        direction: weekMode ? undefined : request.direction || undefined,
        goalId: weekMode ? undefined : goalId,
        providerId,
        model: model || undefined,
        effort: effort || undefined,
        instructions: request.instructions || undefined,
      });
      // Leave the page mid-draft and the app still says when it's done.
      const row = await generationWatch.watch(draftRequest, {
        clientId: id,
        clientName: client?.name ?? "",
        // its own page, not the plan chat fallback: in plan chat only this page runs only for an archived member
        href: `/clients/${id}/generate`,
      });
      allGens = [row, ...allGens.filter((g) => g.id !== row.id)];
      if (row.status === "cancelled") {
        onGenerationCancelled(row);
        return;
      }
      gen = row;
      const nextPhase = generationPhase(row);
      if (nextPhase === "failed") {
        failReason = row.error ?? null;
      }
      phase = nextPhase;
    } catch (err) {
      try {
        const gens = await api.generations(id);
        allGens = gens;
        const latest = gens[0] ?? null;
        if (latest?.status === "cancelled") {
          onGenerationCancelled(latest);
          return;
        }
        if (isLivePending(latest)) {
          gen = latest;
          phase = "generating";
          startPolling(latest.id);
          return;
        }
        // a refused request (a logged week, a changed program) wrote no draft: the newest one's error isn't this one's
        const refused = [409, 422].includes((err as { status?: number }).status ?? 0);
        failReason = (refused ? null : latest?.error) ?? (err as Error).message ?? null;
      } catch {
        failReason = (err as Error).message || null;
      }
      phase = "failed";
    } finally {
      if (phase === "failed") sentBrief = null;
    }
  }

  /** Save an edited block plan as the next version (no AI) and show it. */
  async function savePlan(phasing: ProgramPhasingDto) {
    if (!gen) return;
    const child = await api.savePhasing(gen.id, phasing);
    allGens = [child, ...allGens.filter((g) => g.id !== child.id)];
    gen = child;
  }

  /** A hand edit saved the next version: it becomes the one under review. */
  function showEdit({ generation }: DraftEditResultDto) {
    allGens = [generation, ...allGens.filter((g) => g.id !== generation.id)];
    gen = generation;
  }

  /** A note applied as a revision: the new version becomes the one under review. */
  function showRevision(child: GenerationDto) {
    allGens = [child, ...allGens.filter((g) => g.id !== child.id)];
    // Approved while the revision ran: the program came from the version on screen, so stay on it.
    if (newProgram) return;
    gen = child;
  }

  async function approve() {
    if (!gen) return;
    // The version the trainer approved — a revision landing meanwhile must not take its place.
    const target = gen;
    approving = true;
    approveError = null;
    try {
      newProgram = await api.approveGeneration(target.id);
      const approved: GenerationDto = { ...target, status: "approved", approvedProgramId: newProgram.id }; // backend flips it; keep the pill in sync
      allGens = allGens.map((g) => (g.id === target.id ? approved : g));
      gen = approved;
    } catch (err) {
      approveError = { id: target.id, message: (err as Error).message || "Could not apply this draft" };
    } finally {
      approving = false;
    }
  }

  async function reject(reason: string) {
    if (!gen || approving) return;
    const target = gen;
    rejecting = true;
    rejectError = null;
    try {
      gen = await api.rejectGeneration(target.id, reason || undefined);
    } catch (err) {
      rejectError = { id: target.id, message: (err as Error).message || "Could not reject this draft. Try again." };
    } finally {
      rejecting = false;
    }
  }

  function reset() {
    stopPolling();
    gen = null;
    newProgram = null;
    failReason = null;
    cancelledNote = null;
    phase = "form";
  }

  const matchedExamples = $derived(
    selectExamples(
      examples,
      {
        goals: client?.goals ?? null,
        daysPerWeek: client?.sessionsPerWeek ?? null,
        level: client?.experience ?? null,
      },
      { excludeProgramId: current?.id ?? null, limit: 2 }
    )
  );

  const preview = $derived(
    instructionsPreview({
      goal: goalName,
      direction: weekMode ? (current?.direction ?? "") : request.direction,
      learned,
      instructions: request.instructions,
    })
  );
  const rows = $derived(
    client
      ? ledgerRows({
          clientId: id,
          client,
          current,
          pending,
          weekMode,
          plannedWeeks,
          recentLogs,
          periodContext,
          templates: selectedTemplates,
          learned,
          matchedExamples: matchedExamples.map((e) => e.program.name),
          goal: goalName,
        })
      : []
  );
  const summary = $derived(
    client ? summaryLine({ client, current, pending, recentLogs, rulesOn: selectedTemplates.length }) : []
  );

  /** Logs for every client (the ledger counts them); the block-plan line only when a program is active. */
  async function loadProgramContext() {
    logs = await api.sessionLogs(id);
    if (!current) {
      periodContext = null;
      return;
    }
    periodContext = periodContextLine(current, logs, weekMode);
  }

  /** Activate asks when Week 1 starts first (StartDateDialog). */
  let startDialogOpen = $state(false);
  /** Make the approved-but-inactive program live from `startsOn`; the form then builds on it. */
  async function activate(startsOn: string) {
    if (!pending || activating) return;
    activating = true;
    activateError = null;
    try {
      const p = await api.setProgramStatus(pending.id, "active", startsOn);
      current = p;
      goalId = p.goalId ?? null;
      activated = p;
      pending = null;
      weekMode = null;
      cancelledNote = null;
      programs = programs.map((x) => (x.id === p.id ? p : x));
      await loadProgramContext();
    } catch (err) {
      activateError = (err as Error).message;
    } finally {
      activating = false;
      startDialogOpen = false;
    }
  }

  async function saveAsTemplate() {
    if (!instructions.trim() || !tplName.trim()) return;
    savingTpl = true;
    try {
      const tpl = await api.createInstructionTemplate({ name: tplName.trim(), content: instructions.trim() });
      own = [...own, tpl];
      tplName = "";
      instructions = "";
      selected = [...selected, tpl.id];
    } finally {
      savingTpl = false;
    }
  }

  function toggleTemplate(id2: string) {
    selected = selected.includes(id2) ? selected.filter((s) => s !== id2) : [...selected, id2];
  }

  /** Settles once the form/review data (stage 2 of firstLoad) is in; the review waits on it. */
  let restLoaded: Promise<void> = Promise.resolve();
  /** The member's bpm zones today, for the draft's interval breakdown; null = none (zones show on their own). */
  let hrZones = $state<readonly HrZone[] | null>(null);

  async function firstLoad() {
    const params = new URLSearchParams(page.url.search);
    // Stage 1: just what decides the page state and draws the progress / failed view.
    const [detail, gens, provList] = await Promise.all([data.member ?? api.client(id), api.generations(id), api.providers()]);
    api.hrProfiles(id).then((v) => (hrZones = profileOn(v, localDateOf(Date.now()))?.zones ?? null), () => {});
    current = detail.currentProgram;
    goalId = current?.goalId ?? null;
    programs = detail.programs;
    providers = provList.filter((p) => p.configured);
    if (providers.length) providerId = providers[0].id;

    // Fill with AI handoff from the builder or the program page: ?fill=<programId>
    const fillParam = params.get("fill");
    if (fillParam) fillTarget = programs.find((p) => p.id === fillParam) ?? (await api.program(fillParam).catch(() => null));

    // Phase-signal handoff: ?week=<targetWeek>
    const weekParam = params.get("week");
    const parsedWeek = weekParam ? Number.parseInt(weekParam, 10) : NaN;
    if (
      !fillTarget &&
      current &&
      current.status === "active" &&
      !Number.isNaN(parsedWeek) &&
      parsedWeek >= 2 &&
      parsedWeek <= current.weeks.length
    ) {
      weekMode = parsedWeek;
    } else {
      weekMode = null;
    }

    allGens = gens;
    pending = pendingProgram(gens, programs);
    const latest = gens[0] ?? null;
    const initialPhase = generationPhase(latest);
    if (initialPhase === "generating" || initialPhase === "review" || initialPhase === "failed") {
      gen = latest;
      phase = initialPhase;
      if (initialPhase === "failed") {
        failReason = latest.error;
      }
    }

    // Stage 2: the form and review data. The progress and failed views show without it;
    // the form and review keep the skeleton until it lands.
    restLoaded = loadRest(params);
    if (phase === "generating" || phase === "failed") client = detail.client;
    if (phase === "generating" && latest) startPolling(latest.id);
    await restLoaded;
    client = detail.client;
  }

  async function loadRest(params: URLSearchParams) {
    const [exList, prefs, ownList, savedChoice, exampleList, goalList] = await Promise.all([
      api.exercises(),
      api.preferences(),
      api.instructionTemplates(),
      api.weeksChoice().catch(() => "same" as const),
      api.examples(),
      api.trainingGoals().catch(() => null),
      loadProgramContext(),
    ]);
    goals = goalList;
    learned = effectivePreferences(prefs, id);
    catalogById = new Map(exList.map((e) => [e.id, e]));
    own = ownList;
    examples = exampleList;
    blockWeeks = defaultBlockWeeks(current);
    weeksChoice = defaultWeeksChoice(current, savedChoice);

    // Phase-signal handoff (?tpl=<templateId>&note=<prefill>), or the brief kept from before a detour.
    const brief = initialBrief(
      readGenerateBrief(briefKey),
      { note: params.get("note"), tpl: params.get("tpl") },
      (t) => templates.some((x) => x.id === t),
    );
    instructions = brief.instructions;
    selected = brief.selected;
    briefHandoff = brief.handoff ?? "";
    briefReady = true;
  }

  onMount(() => {
    firstLoad().catch(onLoadError);
  });

  /** AI drafts off for this account: a draft that exists still opens for review; the form to start one sends a direct visit to the member's page. */
  const aiDraft = $derived(featureOn(page.data.session, "aiDrafts"));
  /** A failed draft's way on; with AI writing off, never one that starts a new draft. */
  const failedWay = $derived(failedDraftAction(aiDraft, { hasParent: !!gen?.parentGenerationId, startedHere: !!startedAtIso }));
  $effect(() => {
    if (aiDraft || client === null || phase !== "form") return;
    const to = aiScreenRedirect(page.data.session, id);
    if (to) void goto(to, { replaceState: true });
  });
</script>

<svelte:head><title>Generate program{client ? ` · ${client.name}` : ""} · Program Tracker</title></svelte:head>

<LeaveGuard {guard} />

{#if loadError}
  <ClientLoadError error={loadError} />
{:else if client === null && watching}
  <!-- ?watch=1 (Watch progress): the progress view's own shape, so nothing jumps when it lands -->
  <SkeletonHead label="Loading generation…" />
  <section class="panel narrow">
    <div class="panel-body stack">
      <GeneratingState />
      <Button variant="ghost" disabled>Cancel generation</Button>
    </div>
  </section>
{:else if client === null}
  <!-- The form's own two-column shape: composer left, "What the AI reads" right. -->
  <SkeletonHead label="Loading member…" />
  <div class="gf-grid" aria-hidden="true">
    <div class="col">
      <div class="gf-ctx">
        <div class="skel-summary"><span class="t">AI reads</span><Skeleton shape="line" h="11px" w="min(260px, 50%)" /><span class="more">Details</span></div>
      </div>
      <div class="starters">
        {#each [372, 230, 189] as w, i (i)}<Skeleton shape="round" h="var(--starter-h, 31px)" w={`min(${w}px, 100%)`} />{/each}
      </div>
      <div class="box">
        <div class="skel-text"></div>
        <div class="keep"><span class="skel-line"><Skeleton shape="line" h="11px" w="min(360px, 80%)" /></span></div>
        <div class="block-shape"><Skeleton h="26px" w="190px" /><Skeleton h="23px" w="206px" /></div>
        <div class="rules">
          <span class="lbl">Rules</span>
          {#each [118, 184, 140, 128, 126, 132, 168, 140, 190, 172, 210, 96] as w, i (i)}<Skeleton shape="round" h="25px" w={`${w}px`} />{/each}
          <span class="manage skel-manage">Manage templates →</span>
        </div>
        <div class="row">
          <Skeleton shape="line" h="11px" w="112px" />
          <span class="spacer"></span>
          <Skeleton h="26px" w="152px" />
        </div>
      </div>
      <p class="safe">Nothing goes live — the draft waits for your review.</p>
    </div>
    <aside class="gf-aside">
      <SkeletonPanel title="What the AI reads" label="Loading member…">
        <div class="aside-body"><InputLedger rows={LEDGER_KEYS.map((key) => ({ key, value: "", lamp: "gray" }))} compact loading /></div>
      </SkeletonPanel>
      <section class="panel">
        <details class="recv"><summary>Your instructions as the AI gets them</summary></details>
      </section>
    </aside>
  </div>
{:else if phase !== "review" || !gen?.draft}
  <PageHead
    title={fillTarget
      ? `Fill “${fillTarget.name}” with AI`
      : phase === "form"
      ? generateTitle(current, weekMode)
      : weekMode ? `Draft week ${weekMode} with AI` : "Draft next block with AI"}
    sub={fillTarget
      ? fillWrites.length
        ? `Writes ${client.name.split(" ")[0]}'s ${weekRangeLabel(fillWrites)} in full from your ${weekRangeLabel(fillKept)}, following the block plan. ${weekRangeLabel(fillKept)} stay${fillKept.length === 1 ? "s" : ""} exactly as ${fillKept.length === 1 ? "it is" : "they are"}.`
        : "Every week is yours or logged — nothing left to fill."
      : phase === "form"
      ? generateSubtitle({ firstName: client.name.split(" ")[0], current, weekMode, plannedWeeks, recentLogs })
      : weekMode
      ? `Re-drafts ${client.name.split(" ")[0]}'s week ${weekMode} of ${plannedWeeks} from this week's logs — the pre-drafted week ${weekMode} is replaced on approval.`
      : `Reads ${client.name.split(" ")[0]}'s profile, ${current ? `“${current.name}”` : "no program yet"}, and 8 weeks of logged sets.`}
    crumbs={[{ href: `/clients/${id}`, label: client.name }, { label: fillTarget ? "Fill with AI" : weekMode ? `Draft week ${weekMode}` : "Generate" }]}
  />

  {#if phase === "form"}
    {@const firstName = client.name.split(" ")[0]}
    {#if activated}
      <DraftBanner class="gf-state" tone="done" title={`“${activated.name}” is live`} text={`${firstName} can see it now. New drafts build on it.`} />
    {:else if pending}
      {@const p = pending}
      <!-- the version of the draft it was approved from; the new program's own version is always 1 -->
      {@const dv = approvedDraftVersion(allGens, p.id)}
      <DraftBanner
        class="gf-state"
        title={dv ? `v${dv} approved, not active` : "Approved, not active"}
        text={`“${p.name}” — ${firstName} can't see it yet, and new drafts can't build on it until you activate it.`}
      >
        {#snippet actions()}
          <Button small href="/programs/{p.id}">Open program</Button>
          <Button small type="button" onclick={() => (startDialogOpen = true)} disabled={activating}>
            {activating ? "Activating…" : "Activate"}
          </Button>
        {/snippet}
      </DraftBanner>
      {#if activateError}<Note tone="bad" role="status">{activateError}</Note>{/if}
    {:else if cancelledNote === "block"}
      <DraftBanner class="gf-state" tone="quiet" title="Generation cancelled" text="Nothing was drafted — your brief is kept below." />
    {/if}

    <div class="gf-grid">
      <div class="col">
        <details class="gf-ctx">
          <summary>
            <span class="t">AI reads</span>
            {#each summary as b (b.text)}
              <span class="pt"><span class="lamp {b.lamp}" aria-hidden="true"></span>{b.text}</span>
            {/each}
            <span class="more">Details</span>
          </summary>
          <div class="body">
            <InputLedger {rows} />
            <p class="label">Your instructions as the AI gets them</p>
            <pre class="merged">{preview}</pre>
          </div>
        </details>

        <div class="starters">
          {#each STARTERS[starterMode(current, weekMode)] as s (s)}
            <button
              type="button"
              class="starter"
              onclick={() => {
                instructions = s;
                textareaEl?.focus();
              }}>{s}</button
            >
          {/each}
        </div>

        <form
          class="box"
          onsubmit={(e) => {
            e.preventDefault();
            start();
          }}
        >
          <label class="sr" for="g-instructions">What should this {weekMode ? "week" : "block"} do?</label>
          <textarea
            id="g-instructions"
            bind:this={textareaEl}
            bind:value={instructions}
            maxlength={NOTE_MAX}
            rows="4"
            aria-describedby={meter.show ? "g-count" : undefined}
            placeholder="What should this {weekMode ? 'week' : 'block'} do? Optional — leave blank to draft from the inputs alone."
          ></textarea>
          {#if meter.show}
            <div class="count" id="g-count">
              <span class="split">note {fmt(meter.split.note)} · rules {fmt(meter.split.rules)}</span>
              <span class="pill" class:over={meter.over}>{fmt(meter.used)} / {fmt(meter.max)}</span>
            </div>
          {/if}
          {#if (weekMode || fillTarget) && goalName}
            <p class="goal-read"><strong>Training goal</strong> · {goalName}</p>
          {/if}
          {#if weekMode && current?.direction}
            <div class="standing"><strong>Block direction</strong> · {current.direction}</div>
          {:else if !weekMode && !fillTarget}
            <label class="keep" class:on={keep}>
              <input type="checkbox" bind:checked={keep} /> Keep as the block's direction — every weekly draft follows it
            </label>
          {/if}
          {#if fillTarget && fillTooLong}
            <p class="box-help bad">AI fills blocks of up to {MAX_AI_BLOCK_WEEKS} weeks; this one has {fillTarget.weeks.length}. Fill the rest by hand.</p>
          {/if}
          {#if !weekMode && !fillTarget}
            {#if roles.programs}
              <div class="goal-pick">
                <TrainingGoalPicker {goals} value={goalId} currentName={current?.goalName} onchange={(v) => (goalId = v)} oncreate={roles.library ? addGoal : undefined} />
              </div>
            {/if}
            <div class="block-shape">
              <div class="len">
                <InputUnit
                  label="Block length"
                  unit="weeks"
                  width="auto"
                  min={MIN_BLOCK_WEEKS}
                  max={MAX_AI_BLOCK_WEEKS}
                  bind:value={() => (Number.isFinite(blockWeeks) ? blockWeeks : null), (v) => (blockWeeks = v ?? NaN)}
                  error={blockWeeksValid ? null : `AI drafts are ${MIN_BLOCK_WEEKS}–${MAX_AI_BLOCK_WEEKS} weeks. Longer blocks: build them by hand.`}
                />
              </div>
              <Segmented
                label="Weeks"
                lead="Weeks"
                value={weeksChoice}
                onchange={(v) => (weeksChoice = v)}
                items={[
                  { value: "same", label: "Same every week" },
                  { value: "alternate", label: "A/B weeks", title: "Odd weeks run routine A, even weeks routine B. The AI writes both and progresses each." },
                ]}
              />
            </div>
            {#if abHint}
              <div class="box-note">
                <Note tone="warn">
                  Your note mentions A/B weeks, but Weeks is set to Same every week.
                  <button type="button" class="linkish" onclick={() => (weeksChoice = "alternate")}>Turn on A/B weeks?</button>
                </Note>
              </div>
            {/if}
          {/if}
          {#if request.directionTooLong}
            <div class="box-note">
              <Note tone="bad">A block direction is limited to 500 characters — shorten it or untick “Keep”.</Note>
            </div>
          {/if}
          {#if meter.over}
            {@const noteCounts = !noteAsDirection}
            {@const canCut = noteCounts && meter.overBy <= meter.split.note}
            <div class="box-note">
              <Note tone="bad" role="status">
                {noteCounts ? "The note and rules come to" : "The rules come to"} <span class="fig">{fmt(meter.used)}</span> characters; the AI reads up to <span class="fig">{fmt(meter.max)}</span>.
                {#if meter.fixRule}
                  {@const fix = meter.fixRule}
                  <span class="nobr"
                    ><button type="button" class="linkish" onclick={() => (selected = selected.filter((s) => s !== fix.id))}>Turn off “{fix.name}”</button
                    >{#if !canCut}.{/if}</span
                  >{#if canCut}&#32;or cut <span class="fig">{fmt(meter.overBy)}</span> from the note.{/if}
                {:else}
                  Turn off a rule{#if canCut}&#32;or cut <span class="fig">{fmt(meter.overBy)}</span> from the note{/if}.
                {/if}
              </Note>
            </div>
          {/if}
          <div class="rules">
            <span class="lbl">Rules</span>
            {#each templates as t (t.id)}
              <ToggleChip on={selected.includes(t.id)} title={t.content} onclick={() => toggleTemplate(t.id)}>
                {#if selected.includes(t.id)}<Icon name="check" />{/if}
                {t.name}
                {#if meter.over}<span class="sz">{fmt(t.content.length)}</span>{/if}
              </ToggleChip>
            {/each}
            <Button variant="ghost" small type="button" onclick={() => (peek = !peek)}>
              {peek ? "Hide rules" : "Read rules"}
            </Button>
            {#if own.length === 0}
              <span class="subtle">Write a note above and save it as your own rule.</span>
            {/if}
            <a class="manage" href="/templates">Manage templates →</a>
          </div>
          <div class="row">
            <ModelSettings {providers} bind:providerId bind:model bind:effort hint="Applies to this draft." />
            <span class="spacer"></span>
            {#if !weekMode}
              <span class="wait" title="One week's typical time × {fillTarget ? fillWrites.length : blockWeeks} weeks">{waitLabel(waitSeconds)}</span>
            {/if}
            <Button
              variant="primary"
              type="submit"
              disabled={request.directionTooLong || meter.over || !providerId || (fillTarget ? fillTooLong || fillWrites.length === 0 : !weekMode && !blockWeeksValid)}
            >
              {#snippet icon()}<Icon name="sparkle" />{/snippet}
              {fillTarget ? `Fill ${weekRangeLabel(fillWrites)}` : weekMode ? `Draft week ${weekMode}` : "Generate draft"}
            </Button>
          </div>
        </form>
        <p class="safe">Nothing goes live — the draft waits for your review.</p>

        {#if peek}
          <div class="tpl-peek">
            {#each selectedTemplates as t (t.id)}
              <div><strong>{t.name}</strong><p>{t.content}</p></div>
            {:else}
              <p class="subtle">No rules on.</p>
            {/each}
          </div>
        {/if}

        {#if instructions.trim()}
          <div class="save-tpl">
            <div class="tpl-name"><InputField label="Template name" hideLabel placeholder="Template name, e.g. ‘Deload policy’" bind:value={tplName} maxlength={80} /></div>
            <Button variant="ghost" small type="button" onclick={saveAsTemplate} disabled={savingTpl || !tplName.trim()}>
              {savingTpl ? "Saving…" : "Save note as template"}
            </Button>
          </div>
        {/if}
        {#if client.limitations}
          <Note tone="bad">Limitations always apply, regardless of instructions: “{client.limitations}”</Note>
        {/if}
      </div>

      <aside class="gf-aside">
        <Panel title="What the AI reads">
          <div class="aside-body"><InputLedger {rows} compact /></div>
        </Panel>
        <section class="panel">
          <details class="recv">
            <summary>Your instructions as the AI gets them</summary>
            <pre class="merged">{preview}</pre>
          </details>
        </section>
      </aside>
    </div>

  {:else if phase === "generating"}
    <section class="panel narrow">
      <div class="panel-body stack">
        <GeneratingState
          providerLabel={providers.find((p) => p.id === (gen?.providerId ?? providerId))?.label ?? providerId}
          model={gen?.model || model || provider?.model || ""}
          startedAt={gen?.createdAt ?? startedAtIso}
        />
        <Button variant="ghost" onclick={cancelRunning} disabled={cancelling}>
          {cancelling ? "Cancelling…" : "Cancel generation"}
        </Button>
      </div>
    </section>

  {:else}
    <section class="panel narrow">
      <div class="panel-body stack">
        <p class="err">Generation failed. {shortReason(failReason) ?? "Provider error or the draft failed validation."}</p>
        {#if failedWay === "previous"}
          <Button
            variant="ghost"
            onclick={() => {
              const parent = allGens.find((g) => g.id === gen?.parentGenerationId) ?? null;
              if (parent) {
                gen = parent;
                phase = "review";
              } else {
                phase = "form";
              }
            }}
          >
            Back to previous draft
          </Button>
        {:else if failedWay === "retry"}
          <!-- Failed in this visit: the brief and settings are still in the form, so re-run them as they are. -->
          <div class="retry">
            <Button variant="primary" onclick={start}>Try again</Button>
            <Button variant="ghost" onclick={() => (phase = "form")}>Change settings</Button>
          </div>
        {:else if failedWay === "settings"}
          <Button variant="ghost" onclick={() => (phase = "form")}>Back to settings</Button>
        {:else}
          <!-- AI writing is off for this account: nothing here can start a new draft -->
          <Button variant="ghost" href={`/clients/${id}`}>Back to member</Button>
        {/if}
      </div>
    </section>
  {/if}

{:else if gen?.draft}
  <DraftReview
    zones={hrZones}
    {gen}
    gens={allGens}
    {client}
    {current}
    {catalogById}
    {newProgram}
    {approving}
    approveError={approveError?.id === gen.id ? approveError.message : null}
    {rejecting}
    rejectError={rejectError?.id === gen.id ? rejectError.message : null}
    revisionCancelled={cancelledNote === "revision"}
    onapprove={approve}
    onreject={reject}
    onreset={reset}
    onsaveplan={savePlan}
    onrevised={showRevision}
    oneditsaved={showEdit}
    aiDrafts={aiDraft}
  />
{/if}


{#if pending}
  <StartDateDialog mode={startDialogOpen ? "activate" : null} program={pending as SignalProgram} onconfirm={activate} onclose={() => (startDialogOpen = false)} replacing={current?.status === "active" ? current.name : null} member={client?.name.split(" ")[0]} />
{/if}

<style>
  .manage { font: 500 12px var(--font-ui); color: var(--muted); margin-left: auto; }
  .manage:hover { color: var(--ink); }
  /* touch: a 44px-tall hit area around the same 12px text link (WCAG 2.5.5) */
  @media (pointer: coarse) {
    .manage { display: inline-flex; align-items: center; min-height: 44px; padding-inline: 8px; margin-block: -10px; margin-right: -8px; }
  }
  .skel-manage { flex-basis: 100%; text-align: right; }
  .save-tpl { display: flex; gap: 8px; margin-top: 14px; }
  .tpl-name { flex: 1; min-width: 0; }

  .merged {
    margin: 0;
    font: 12px/1.6 var(--font-mono);
    background: var(--well);
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 10px 12px;
    white-space: pre-wrap;
    color: var(--ink);
  }

  .narrow { max-width: var(--measure-form); }
  .stack { display: flex; flex-direction: column; gap: 14px; }
  .retry { display: flex; flex-wrap: wrap; gap: 8px; }
  :global(.flash) { margin: 0 0 16px; }

  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .lamp { display: inline-block; width: 8px; height: 8px; border-radius: 99px; flex: none; }

  /* DraftBanner: approved-but-inactive / live / cancelled */
  :global(.gf-state) { margin-bottom: 20px; }

  /* layout: composer + sticky "What the AI reads" column */
  .gf-grid { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 24px; align-items: start; }
  .col > :global(.note) { margin-top: 14px; }
  .gf-aside { position: sticky; top: 20px; display: flex; flex-direction: column; gap: 16px; }
  .aside-body { padding: 6px 14px 10px; }
  .recv summary { cursor: pointer; font-size: 13px; color: var(--blue); padding: 10px 14px; }
  .recv pre { margin: 0 14px 12px; max-height: 260px; overflow: auto; }

  /* narrow: the column folds into a one-line summary above the box */
  .gf-ctx { display: none; border: 1px solid var(--line); border-radius: 6px; margin-bottom: 16px; }
  .gf-ctx > summary { list-style: none; cursor: pointer; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 10px 14px; font-size: 13px; }
  .gf-ctx > summary::-webkit-details-marker { display: none; }
  .gf-ctx .t { font-weight: 600; margin-right: 4px; }
  .gf-ctx .pt { display: inline-flex; gap: 6px; align-items: center; color: var(--muted); }
  .gf-ctx .more { margin-left: auto; color: var(--blue); }
  .gf-ctx > .skel-summary { display: flex; gap: 8px; align-items: center; padding: 10px 14px; font-size: 13px; }
  .gf-ctx .more::after { content: " ▾"; }
  .gf-ctx[open] .more::after { content: " ▴"; }
  .gf-ctx .body { padding: 2px 14px 12px; border-top: 1px solid var(--line-soft); display: grid; gap: 8px; }
  .gf-ctx .label { margin: 6px 0 0; }
  @media (max-width: 959px) {
    .gf-grid { grid-template-columns: 1fr; }
    .gf-aside { display: none; }
    .gf-ctx { display: block; }
  }

  /* composer */
  .starters { display: flex; gap: 8px; flex-wrap: wrap; margin: 0 0 10px; }
  .starter {
    font: 400 13px/1.3 var(--font-ui); border: 1px solid var(--line); background: var(--surface);
    border-radius: 99px; padding: 6px 12px; cursor: pointer; color: var(--ink); text-align: left;
  }
  .starter:hover { border-color: var(--line-strong); background: var(--well); }
  /* the same touch size as the rule chips (.tchip) */
  @media (max-width: 720px), (pointer: coarse) {
    .starter { min-height: 44px; padding: 6px 14px; font-size: 14px; }
    .starters { --starter-h: 44px; }
  }

  .box { border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
  .box:focus-within { border-color: var(--blue); box-shadow: 0 0 0 3px var(--focus-ring); }
  .box textarea {
    display: block; width: 100%; border: 0; resize: vertical; min-height: 96px; padding: 12px 14px 4px;
    font: 15px/1.5 var(--font-ui); color: var(--ink); background: transparent; outline: none;
  }
  .box .skel-text { height: 106px; }
  .keep .skel-line { display: flex; align-items: center; width: 100%; height: 20px; }
  .box textarea::placeholder { color: var(--muted); }
  .block-shape { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 8px 18px; padding: 6px 14px 10px; }
  .len { min-width: 0; }
  .goal-pick { max-width: 340px; padding: 4px 14px 6px; }
  .goal-read { margin: 0; padding: 0 14px 10px; font-size: 13px; }
  .box-help { margin: -4px 14px 10px; font-size: 12px; }
  .box-help.bad { color: var(--bad); }
  .wait { font: 500 12px/1 var(--font-mono); color: var(--muted); }
  .linkish { border: 0; background: none; padding: 0; font: inherit; color: var(--blue); text-decoration: underline; cursor: pointer; }
  .keep { display: flex; align-items: center; gap: 8px; padding: 4px 14px 10px; font-size: 13px; color: var(--muted); }
  .keep input { margin: 0; }
  .keep.on { color: var(--ink); }
  .standing { margin: 0 14px 10px; padding: 8px 10px; border-left: 3px solid var(--blue); background: var(--well); font-size: 13px; }
  .box-note { padding: 0 14px 10px; }
  .count { display: flex; justify-content: flex-end; align-items: center; gap: 8px; padding: 2px 14px 8px; }
  .count .split { font: 400 12px/1 var(--font-ui); color: var(--muted); }
  .count .pill {
    font: 500 12px/1 var(--font-mono); font-variant-numeric: tabular-nums; color: var(--muted);
    border: 1px solid var(--line); border-radius: 99px; padding: 3px 8px;
  }
  .count .pill.over { color: var(--bad); background: var(--bad-bg); border-color: var(--bad-line); }
  .nobr { white-space: nowrap; }
  .fig { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
  .sz { font: 400 11px/1 var(--font-mono); font-variant-numeric: tabular-nums; opacity: 0.75; }
  .rules { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; padding: 10px 14px; min-width: 0; border-top: 1px solid var(--line-soft); }
  .rules .lbl { font-size: 12px; color: var(--muted); margin-right: 2px; }
  .row { display: flex; align-items: center; gap: 8px; padding: 8px 10px 10px 8px; border-top: 1px solid var(--line-soft); flex-wrap: wrap; }
  .spacer { flex: 1; }
  .safe { color: var(--muted); font-size: 13px; margin: 10px 2px 0; }

  .tpl-peek { margin-top: 12px; display: grid; gap: 8px; }
  .tpl-peek div { font-size: 13px; border: 1px solid var(--line-soft); border-radius: 6px; padding: 8px 10px; }
  .tpl-peek strong { display: block; }
  .tpl-peek p { margin: 2px 0 0; color: var(--muted); white-space: pre-line; }
</style>
