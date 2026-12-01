<script lang="ts">
  import { tick, untrack } from "svelte";
  import { page } from "$app/state";
  import { api } from "$lib/api";
  import type { ChatMessageDto, GenerationDto, LlmVerdictDto, ProviderDto } from "$lib/api/types";
  import {
    landingChips,
    landingGreeting,
    landingStarters,
    planIntent,
    planStage,
    type PlanIntent,
  } from "@pt/shared";
  import { applyChatTurn, fmtElapsed, renderMarkdown, stripDraftNotice, submitChatTurn } from "$lib/chatRefine";
  import { loadPlanChat } from "$lib/pageLoads";
  import { planTimeline } from "$lib/plan/thread";
  import { planShell } from "$lib/plan/shell.svelte";
  import { clearDraft, readDraft, writeDraft } from "$lib/localDraft";
  import { liftFeedback } from "$lib/feedback/lift";
  import Composer from "$lib/ui/Composer.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Note from "$lib/ui/Note.svelte";
  import Skeleton from "$lib/ui/Skeleton.svelte";
  import EmptyState from "$lib/ui/EmptyState.svelte";
  import Verdict from "$lib/components/Verdict.svelte";
  import ModelMenu from "$lib/components/plan/ModelMenu.svelte";
  import PlanLanding from "$lib/components/plan/PlanLanding.svelte";
  import PlanMemberSwitcher from "$lib/components/plan/PlanMemberSwitcher.svelte";

  /**
   * One member's plan chat. The conversation is the member's one thread, shared with Draft chat
   * (`chat_messages`); New chat clears it as Draft chat's Clear does. Phase 2: questions go through
   * the chat turn as Q&A; a message that asks for a draft gets a placeholder line, with a one-tap
   * "Just ask" that sends it as a question instead.
   */
  const shell = planShell();
  const id = $derived(page.params.clientId ?? "");
  const thread = $derived(shell.thread(id));
  const firstName = $derived(thread?.client.name.split(/\s+/)[0] ?? "this member");

  let loadedFor = $state<string | null>(null);
  let loadError = $state<string | null>(null);
  let messages = $state<ChatMessageDto[]>([]);
  let gens = $state<GenerationDto[]>([]);
  let providers = $state<ProviderDto[]>([]);
  let verdicts = $state<Record<string, LlmVerdictDto | null>>({});
  const loading = $derived(loadedFor !== id);

  let providerId = $state("");
  let model = $state("");
  let effort = $state("");

  let text = $state("");
  let sending = $state(false);
  let sentAt = $state(0);
  let now = $state(Date.now());
  let sendError = $state<string | null>(null);
  /** "Plan this" turns, not stored yet (drafts come in a later step): the request and its placeholder. */
  let localTurns = $state<{ id: string; at: string; text: string; clientId: string }[]>([]);
  let textarea = $state<HTMLTextAreaElement | null>(null);
  let scrollEl = $state<HTMLDivElement | null>(null);

  const rateable = (m: ChatMessageDto) => m.role === "assistant" && (m.kind === "chat" || m.kind === "proposal");

  /* Unsent text is kept per member (the same key as Draft chat: one conversation per member). */
  const textKey = (clientId: string) => `pt.chat.text.${clientId}`;
  /* The model pick is remembered on this device, shared with Draft chat. */
  const PICK_KEY = "pt.chat.model";
  type Pick = { providerId: string; model: string; effort: string };
  /** Member whose saved text is in the composer; guards saving under the wrong id mid-switch. */
  let textFor = $state("");

  $effect(() => {
    if (id === textFor) return;
    textFor = id;
    text = readDraft<string>(textKey(id))?.data ?? "";
    sendError = null;
  });

  $effect(() => {
    const t = text;
    if (!textFor || textFor !== id) return;
    if (t.trim()) writeDraft(textKey(id), t);
    else clearDraft(textKey(id));
  });

  $effect(() => {
    if (!providers.length || !providerId) return;
    writeDraft<Pick>(PICK_KEY, { providerId, model, effort });
  });

  function restorePick(list: ProviderDto[]) {
    const pick = readDraft<Pick>(PICK_KEY)?.data;
    const p = pick && list.find((x) => x.id === pick.providerId);
    if (pick && p) {
      providerId = p.id;
      model = pick.model && p.models.includes(pick.model) ? pick.model : "";
      effort = pick.effort && p.effortLevels?.includes(pick.effort) ? pick.effort : "";
    } else if (!providerId) {
      providerId = list.find((x) => x.configured)?.id ?? list[0]?.id ?? "";
    }
  }

  // Load (and reload on a member switch) the conversation, drafts and providers in one round.
  $effect(() => {
    const clientId = id;
    untrack(() => load(clientId));
  });

  async function load(clientId: string) {
    loadError = null;
    try {
      const res = await loadPlanChat(api, clientId);
      if (clientId !== id) return; // switched again meanwhile
      messages = res.messages;
      gens = res.generations;
      if (!providers.length) {
        providers = res.providers;
        restorePick(res.providers);
      }
      loadedFor = clientId;
    } catch (err) {
      if (clientId !== id) return;
      loadError = (err as Error).message || "Couldn't load this conversation";
      loadedFor = clientId;
    }
  }

  // Verdicts for the rateable replies, in one call per batch (never one per message).
  $effect(() => {
    const missing = messages.filter((m) => rateable(m) && !(m.id in verdicts)).map((m) => m.id);
    if (missing.length === 0) return;
    for (const mid of missing) verdicts[mid] = null;
    api
      .llmVerdicts(missing)
      .then((found) => {
        for (const v of found) verdicts[v.subjectId] = v;
      })
      .catch(() => {});
  });

  // The sidebar's New chat clears this member's conversation.
  $effect(() => {
    shell.clear = clearChat;
    shell.canClear = !loading && !sending && (messages.length > 0 || localTurns.some((t) => t.clientId === id));
    return () => {
      shell.clear = null;
      shell.canClear = false;
    };
  });

  // Elapsed time on the thinking row.
  $effect(() => {
    if (!sending) return;
    now = Date.now();
    const t = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(t);
  });

  const timeline = $derived(planTimeline(messages, gens));
  const mine = $derived(localTurns.filter((t) => t.clientId === id));
  const empty = $derived(timeline.length === 0 && mine.length === 0 && !sending);

  // Keep the newest line in view.
  $effect(() => {
    void timeline.length;
    void mine.length;
    void sending;
    tick().then(() => {
      if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;
    });
  });

  const ctx = $derived(
    thread
      ? {
          firstName,
          stage: planStage(thread),
          programName: thread.program?.name ?? null,
          week: thread.program?.week ?? null,
          plannedWeeks: thread.program?.plannedWeeks ?? null,
          sessionsPerWeek: thread.client.sessionsPerWeek,
        }
      : null,
  );
  const chips = $derived(ctx ? landingChips(ctx) : []);
  const greeting = $derived(ctx ? landingGreeting(ctx) : "");
  const starters = $derived(ctx ? landingStarters(ctx) : []);
  const placeholder = $derived(`Ask about ${firstName}, or say what to plan`);

  async function clearChat() {
    try {
      await api.clearChat(id);
      messages = await api.chatMessages(id);
      localTurns = localTurns.filter((t) => t.clientId !== id);
      sendError = null;
      void shell.refresh(id);
    } catch (err) {
      sendError = (err as Error).message || "Couldn't clear the chat";
    }
  }

  /** Send: a question goes to Q&A; a request for a draft gets the placeholder line for now. */
  function send(input: string, intent: PlanIntent = planIntent(input)) {
    const message = input.trim();
    if (!message || sending) return;
    if (intent === "plan") {
      localTurns = [...localTurns, { id: `local-${Date.now()}`, at: new Date().toISOString(), text: message, clientId: id }];
      if (text.trim() === message) text = "";
      return;
    }
    void ask(message);
  }

  async function ask(message: string) {
    if (!providerId) {
      sendError = "No AI model is set up.";
      return;
    }
    sendError = null;
    const clientId = id;
    const optimistic: ChatMessageDto = {
      id: `pending-${Date.now()}`,
      role: "trainer",
      kind: "chat",
      content: message,
      generationId: null,
      createdAt: new Date().toISOString(),
    };
    messages = [...messages, optimistic];
    if (text.trim() === message) text = "";
    sending = true;
    sentAt = Date.now();
    try {
      const res = await submitChatTurn(api, {
        clientId,
        target: null,
        message,
        providerId: providerId || undefined,
        model: model || undefined,
        effort: effort || undefined,
      });
      if (clientId !== id) return;
      ({ messages, gens } = applyChatTurn({ messages: messages.filter((m) => m.id !== optimistic.id), gens }, res));
      void shell.refresh(clientId);
    } catch (err) {
      if (clientId !== id) return;
      messages = messages.filter((m) => m.id !== optimistic.id);
      if (!text.trim()) text = message;
      sendError = (err as Error).message || "Send failed";
    } finally {
      sending = false;
      tick().then(() => textarea?.focus());
    }
  }

  /** "Just ask": the placeholder's one-tap switch sends the same words as a question. */
  function justAsk(turnId: string) {
    const turn = localTurns.find((t) => t.id === turnId);
    if (!turn) return;
    localTurns = localTurns.filter((t) => t.id !== turnId);
    void ask(turn.text);
  }

  function fillComposer(s: string) {
    text = s;
    tick().then(() => textarea?.focus());
  }

  type Row =
    | { type: "item"; at: string; item: (typeof timeline)[number] }
    | { type: "local"; at: string; turn: (typeof mine)[number] };
  const rows = $derived<Row[]>(
    [
      ...timeline.map((item) => ({ type: "item" as const, at: item.at, item })),
      ...mine.map((turn) => ({ type: "local" as const, at: turn.at, turn })),
    ].sort((a, b) => a.at.localeCompare(b.at)),
  );
</script>

{#snippet chatComposer(raised: boolean)}
  <Composer bind:value={text} bind:textarea {placeholder} label={`Message about ${firstName}`} busy={sending} {raised} onsend={(t) => send(t)}>
    {#snippet tools()}
      {#if providers.length}<ModelMenu {providers} bind:providerId bind:model bind:effort up={!raised} />{/if}
    {/snippet}
  </Composer>
{/snippet}

{#snippet errorNote()}
  {#if sendError}<div class="send-error"><Note tone="bad">{sendError}</Note></div>{/if}
{/snippet}

{#snippet aiMark()}
  <span class="mark" aria-hidden="true"><Icon name="sparkle" /></span>
{/snippet}

{#snippet message(m: ChatMessageDto)}
  {#if m.kind === "edit"}
    <div class="m sys"><Icon name="pencil" /><span>{m.content}</span></div>
  {:else if m.role === "trainer"}
    <div class="m you"><div class="bubble">{m.content}</div></div>
  {:else if m.kind === "error"}
    <div class="m ai">{@render aiMark()}<div class="ai-body"><Note tone="bad">{m.content}</Note></div></div>
  {:else if m.kind === "draft"}
    {@const body = stripDraftNotice(m.content)}
    <div class="m ai">
      {@render aiMark()}
      <div class="ai-body">
        {#if body}<div class="text md">{@html renderMarkdown(body)}</div>{/if}
        <p class="aside"><Icon name="layers" />A new draft version. <a href={`/clients/${id}/chat`}>Open it in Draft chat</a></p>
      </div>
    </div>
  {:else}
    <div class="m ai">
      {@render aiMark()}
      <div class="ai-body">
        <div class="text md">{@html renderMarkdown(m.content)}</div>
        {#if m.kind === "proposal"}
          <p class="aside"><Icon name="layers" />A proposed change to a draft. <a href={`/clients/${id}/chat`}>Build it in Draft chat</a></p>
        {/if}
        <div class="ai-foot">
          <Verdict subjectKind="chat_message" subjectId={m.id} initial={verdicts[m.id] ?? null} noun={m.kind === "proposal" ? "proposal" : "reply"} clientId={id} clientName={firstName} />
        </div>
      </div>
    </div>
  {/if}
{/snippet}

<header class="plan-head">
  {@render shell.lead()}
  <PlanMemberSwitcher threads={shell.threads ?? []} activeId={id} />
</header>

{#if shell.threads && !thread}
  <div class="pad"><EmptyState>Member not found.</EmptyState></div>
{:else if loading || !thread}
  <div class="thread-wrap" aria-busy="true">
    <div class="land-sk" aria-hidden="true">
      <Skeleton shape="line" h="26px" w="min(420px, 80%)" />
      <Skeleton h="104px" w="100%" />
      <div class="sk-chips">{#each [128, 112, 104, 120] as w, i (i)}<Skeleton h="32px" w={`${w}px`} />{/each}</div>
    </div>
  </div>
{:else if loadError}
  <div class="pad"><Note tone="bad">{loadError}</Note></div>
{:else if empty}
  <PlanLanding
    {greeting}
    {chips}
    {starters}
    {firstName}
    onprompt={(prompt, intent) => send(prompt, intent)}
    onstarter={fillComposer}
    notice={errorNote}
  >
    {#snippet composer()}{@render chatComposer(true)}{/snippet}
  </PlanLanding>
{:else}
  <div class="scroll" bind:this={scrollEl}>
    <div class="thread" role="log" aria-live="polite" aria-label={`Conversation about ${firstName}`}>
      {#each rows as r (r.type === "item" ? r.item.id : r.turn.id)}
        {#if r.type === "local"}
          <div class="m you"><div class="bubble">{r.turn.text}</div></div>
          <div class="m ai">
            {@render aiMark()}
            <div class="ai-body">
              <div class="text">Drafting comes in a later step. For now I can answer questions about {firstName}'s training; to draft a block today, use <a href={`/clients/${id}/generate`}>Generate</a> or <a href={`/clients/${id}/chat`}>Draft chat</a>.</div>
              <div class="switch">
                <Button small onclick={() => justAsk(r.turn.id)}>{#snippet icon()}<Icon name="comment" />{/snippet}Just ask</Button>
              </div>
            </div>
          </div>
        {:else if r.item.type === "message"}
          {@render message(r.item.message)}
        {:else}
          <div class="m sys" class:bad={r.item.tone === "bad"} class:busy={r.item.tone === "busy"}>
            <Icon name={r.item.tone === "bad" ? "x" : r.item.tone === "busy" ? "timer" : "check"} /><span>{r.item.label}</span>
          </div>
        {/if}
      {/each}
      {#if sending}
        <div class="m ai" role="status">
          {@render aiMark()}
          <div class="ai-body"><div class="think"><span class="spinner" aria-hidden="true"></span>Thinking… {fmtElapsed(now - sentAt)}</div></div>
        </div>
      {/if}
    </div>
  </div>
  <div class="dock" {@attach liftFeedback}>
    <div class="dock-in">
      {@render errorNote()}
      {@render chatComposer(false)}
      <p class="fine"><Icon name="lock" />Nothing reaches {firstName} until you approve a draft.</p>
    </div>
  </div>
{/if}


<style>
  .plan-head {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 56px;
    padding: 0 12px;
    flex: none;
    min-width: 0;
  }
  .pad {
    padding: 24px 28px;
  }
  .thread-wrap {
    flex: 1;
    min-height: 0;
  }
  .land-sk {
    max-width: 720px;
    margin: 0 auto;
    padding: clamp(12px, 14vh, 150px) 28px 0;
    display: grid;
    justify-items: center;
    gap: 22px;
  }
  .sk-chips {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .thread {
    max-width: 760px;
    margin: 0 auto;
    padding: 12px 28px 24px;
    display: flex;
    flex-direction: column;
    gap: 28px;
  }
  .m.you {
    display: flex;
    justify-content: flex-end;
  }
  .bubble {
    max-width: min(78%, 560px);
    background: var(--well-2);
    border-radius: 16px;
    padding: 9px 15px;
    font: 15px/1.55 var(--font-ui);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .m.ai {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr);
    gap: 14px;
    align-items: start;
  }
  .mark {
    width: 28px;
    height: 28px;
    border-radius: 99px;
    border: 1px solid var(--line);
    display: grid;
    place-items: center;
    color: var(--ink);
    background: var(--bg);
  }
  .mark :global(svg) {
    width: 15px;
    height: 15px;
  }
  .ai-body {
    min-width: 0;
    padding-top: 3px;
  }
  .text {
    font: 15px/1.65 var(--font-ui);
    overflow-wrap: anywhere;
  }
  .md :global(.md-table) {
    max-width: 100%;
    overflow-x: auto;
    margin: 0 0 8px;
  }
  .md :global(table) {
    border-collapse: collapse;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .md :global(th),
  .md :global(td) {
    padding: 4px 10px;
    border-bottom: 1px solid var(--line-soft);
    text-align: left;
    vertical-align: top;
    white-space: nowrap;
  }
  .md :global(th) {
    font-weight: 600;
    border-bottom-color: var(--line);
  }
  .md :global(p) {
    margin: 0 0 10px;
  }
  .md :global(p:last-child) {
    margin-bottom: 0;
  }
  .md :global(ul) {
    margin: 0 0 10px;
    padding-left: 20px;
  }
  .ai-foot {
    margin-top: 8px;
  }
  .aside {
    margin: 10px 0 0;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    font-size: 13px;
    color: var(--muted);
  }
  .aside :global(svg) {
    width: 14px;
    height: 14px;
  }
  .switch {
    margin-top: 10px;
  }
  .m.sys {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 12px;
    color: var(--muted);
    text-align: center;
  }
  .m.sys::before,
  .m.sys::after {
    content: "";
    flex: 1;
    min-width: 16px;
    height: 1px;
    background: var(--line-soft);
  }
  .m.sys :global(svg) {
    flex: none;
    width: 14px;
    height: 14px;
    color: var(--good);
  }
  .m.sys.bad :global(svg) {
    color: var(--bad);
  }
  .m.sys.busy :global(svg) {
    color: var(--blue);
  }
  .think {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--muted);
    font-size: 14px;
    padding-top: 2px;
    font-variant-numeric: tabular-nums;
  }
  .spinner {
    width: 14px;
    height: 14px;
    border-radius: 99px;
    border: 2px solid var(--blue-line);
    border-top-color: var(--blue);
    animation: spin 0.8s linear infinite;
    flex: none;
  }
  @keyframes spin {
    to {
      rotate: 360deg;
    }
  }
  .dock {
    flex: none;
    padding: 0 28px 14px;
    padding-bottom: max(14px, env(safe-area-inset-bottom));
    position: relative;
  }
  .dock::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: -24px;
    height: 24px;
    background: linear-gradient(to bottom, transparent, var(--bg));
    pointer-events: none;
  }
  .dock-in {
    max-width: 760px;
    margin: 0 auto;
  }
  .send-error {
    margin-bottom: 10px;
  }
  .fine {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 6px;
    margin: 8px 0 0;
    font-size: 12px;
    color: var(--faint);
    text-align: center;
  }
  .fine :global(svg) {
    flex: none;
    width: 12px;
    height: 12px;
  }
  @media (max-width: 720px) {
    .thread {
      padding: 8px 16px 20px;
      gap: 24px;
    }
    .dock {
      padding: 0 12px 10px;
      padding-bottom: max(10px, env(safe-area-inset-bottom));
    }
    .m.ai {
      grid-template-columns: minmax(0, 1fr);
      gap: 8px;
    }
    .mark {
      width: 24px;
      height: 24px;
    }
    .pad {
      padding: 16px;
    }
    .land-sk {
      padding: 8vh 16px 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
      border-color: var(--blue);
      border-right-color: var(--blue-line);
    }
  }
</style>
