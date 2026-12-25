<script lang="ts">
  import { tick, untrack } from "svelte";
  import { page } from "$app/state";
  import { beforeNavigate } from "$app/navigation";
  import { appPath } from "$lib/portal/lang";
  import { feedbackMode } from "./mode.svelte";
  import { buildContext, chainOf, closeUpFrame, inOpenDialog, isFeedbackUi, shortPath, sourceLabel } from "./capture";
  import { runtimeSnapshot } from "./runtime";
  import { feedbackApi, type CapturedShot } from "./client";
  import TicketPins from "./TicketPins.svelte";
  import AttachmentInput from "./AttachmentInput.svelte";
  import KindFields from "./KindFields.svelte";
  import { captureScale, compressImage, dataUrlToBlob, visibleSlice } from "./images";
  import { ImageTray } from "./tray.svelte";
  import { placePin } from "./layout";
  import { watchBottomBars } from "./lift";
  import InputNote from "$lib/ui/InputNote.svelte";
  import {
    cleanReport,
    feedbackHandle,
    isThinTicket,
    type FeedbackItem,
    type FeedbackKind,
    type FeedbackReport,
  } from "@pt/shared";

  /**
   * Feedback mode overlay, mounted once in the root layout. While picking,
   * every click in the app is intercepted (capture phase, before the app's own
   * handlers) and pins a comment form to the clicked element.
   */

  const NOTE_ID = "fb-pin-comment";

  let hovered = $state<Element | null>(null);
  let selected = $state<Element | null>(null);
  let hoverRect = $state<DOMRect | null>(null);
  let selRect = $state<DOMRect | null>(null);
  let comment = $state("");
  let kind = $state<FeedbackKind | null>(null);
  let report = $state<FeedbackReport>({});
  /** The thin-bug nudge is showing; it shows once per ticket. */
  let nudging = $state(false);
  let nudged = false;
  let includePage = $state(true);
  /** Images the trainer adds on top of the two captures. */
  const tray = new ImageTray();
  let sending = $state(false);
  let error = $state<string | null>(null);
  let toast = $state<string | null>(null);
  /** The pin's rendered height and the Feedback bar's top edge, to keep the pin on screen. */
  let pinH = $state(0);
  let barEl = $state<HTMLElement>();
  let barTop = $state<number | null>(null);
  /** How far a fixed or sticky bar under the pill lifts it (see lift.ts). */
  let autoLift = $state(0);
  /** Existing-item pins: which popover is open, which items could not be placed. */
  let pinOpen = $state<string | null>(null);
  let unplaced = $state<FeedbackItem[]>([]);
  let showUnplaced = $state(false);

  /** The review page is where feedback gets triaged — never pick there. */
  // tickets store the unprefixed path, so pins still match after a language switch
  const here = $derived(appPath(page.url));
  const onReviewPage = $derived(here.startsWith("/feedback"));
  const picking = $derived(feedbackMode.picking && !onReviewPage);

  const hoverLabel = $derived(hovered ? sourceLabel(hovered) : "");
  const selLabel = $derived(selected ? sourceLabel(selected) : "");
  const selVia = $derived(
    selected ? chainOf(selected, 3).map((e) => `${shortPath(e.file)}:${e.line}`) : [],
  );

  const formPos = $derived.by(() => {
    if (!selRect) return null;
    const p = placePin(selRect, pinH, { width: window.innerWidth, height: window.innerHeight, floor: barTop ?? undefined });
    return `left:${p.left}px; top:${p.top}px; width:${p.width}px; max-height:${p.maxHeight}px`;
  });

  /** The bar moved: re-read its top too, so an open pin stays clear of it. */
  function onlift(px: number) {
    if (px === autoLift) return;
    autoLift = px;
    void tick().then(measure);
  }

  function measure() {
    hoverRect = hovered?.isConnected ? hovered.getBoundingClientRect() : null;
    selRect = selected?.isConnected ? selected.getBoundingClientRect() : null;
    barTop = barEl ? barEl.getBoundingClientRect().top : null;
  }

  async function select(el: Element) {
    selected = el;
    hovered = null;
    error = null;
    measure();
    await tick();
    document.getElementById(NOTE_ID)?.focus();
  }

  function widen() {
    const parent = selected?.parentElement;
    if (parent && parent !== document.body) select(parent);
  }

  function close() {
    selected = null;
    comment = "";
    kind = null;
    report = {};
    nudging = false;
    nudged = false;
    tray.clear();
    error = null;
    measure();
  }

  function exit() {
    close();
    hovered = null;
    feedbackMode.set(false);
  }

  // Picker: capture-phase listeners run before any app handler.
  $effect(() => {
    if (!picking) {
      hovered = null;
      return;
    }
    // An open modal (the leave guard, a confirm) is never something to pick:
    // it must keep working, or picking strands the trainer inside it.
    const passes = (t: EventTarget | null) => isFeedbackUi(t as Node) || inOpenDialog(t as Node);
    const block = (e: Event) => {
      if (passes(e.target)) return;
      // A touch press must keep its default, or the finger can't scroll to what
      // it wants to pick (and WebKit may drop the tap's click). The app still
      // never sees it, and only a stationary tap clicks, which `onClick` takes.
      // Only the press itself: Chromium's click is a touch PointerEvent too.
      const touchPress =
        e instanceof PointerEvent && e.pointerType === "touch" && (e.type === "pointerdown" || e.type === "pointerup");
      if (!touchPress) e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onMove = (e: PointerEvent) => {
      // A finger has no hover: a moving touch is a scroll, not a pick.
      if (e.pointerType === "touch") return;
      const t = e.target as Element | null;
      if (!t || isFeedbackUi(t) || t === document.documentElement || t === document.body) {
        hovered = null;
      } else if (t !== hovered) {
        hovered = t;
      }
      measure();
    };
    const onClick = (e: MouseEvent) => {
      if (passes(e.target)) return;
      block(e);
      const t = e.target as Element | null;
      if (t && t !== document.documentElement && t !== document.body) select(t);
    };
    const blocked = ["pointerdown", "mousedown", "pointerup", "mouseup", "dblclick", "auxclick", "submit"];
    document.addEventListener("pointermove", onMove, true);
    document.addEventListener("click", onClick, true);
    for (const ev of blocked) document.addEventListener(ev, block, true);
    document.documentElement.classList.add("feedback-picking");
    return () => {
      document.removeEventListener("pointermove", onMove, true);
      document.removeEventListener("click", onClick, true);
      for (const ev of blocked) document.removeEventListener(ev, block, true);
      document.documentElement.classList.remove("feedback-picking");
    };
  });

  // On the root, so the draft notices above the pill rise with it (lift.ts).
  $effect(() => {
    const root = document.documentElement;
    root.style.setProperty("--feedback-auto-lift", `${autoLift}px`);
    return () => root.style.removeProperty("--feedback-auto-lift");
  });

  // Keep outlines glued to their elements through scroll and resize.
  $effect(() => {
    if (!feedbackMode.on) return;
    window.addEventListener("scroll", measure, { capture: true, passive: true });
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("scroll", measure, { capture: true });
      window.removeEventListener("resize", measure);
    };
  });

  // Esc closes the form, then leaves feedback mode.
  $effect(() => {
    if (!feedbackMode.on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      if (pinOpen) pinOpen = null;
      else if (showUnplaced) showUnplaced = false;
      else if (selected) close();
      else exit();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  // While picking, every app click is blocked, so Back / Forward is how the
  // trainer leaves: drop picking then, even when a leave guard holds the Back
  // and opens its dialog, or the dialog's buttons would be picked instead.
  // Only Back / Forward: a Feedback-UI link ("N sent") keeps the mode on.
  beforeNavigate((nav) => {
    if (nav.type === "popstate" && picking) exit();
  });

  // Navigating away drops a half-written pin on a stale element.
  let lastHere = untrack(() => here);
  $effect(() => {
    const now = here;
    untrack(() => {
      if (now === lastHere) return;
      lastHere = now;
      close();
      hovered = null;
    });
  });

  /** Runs a capture with the picked element outlined in red, so a wider shot still shows what the comment is about. */
  async function outlined<T>(target: HTMLElement, run: () => Promise<T>): Promise<T> {
    const prev = target.style.outline;
    const prevOffset = target.style.outlineOffset;
    target.style.outline = "3px solid var(--bad)";
    target.style.outlineOffset = "2px";
    try {
      return await run();
    } finally {
      target.style.outline = prev;
      target.style.outlineOffset = prevOffset;
    }
  }

  /**
   * A capture, re-encoded like any other image (webp, ≤ 2000px, ≤ 2 MB). The
   * page shot is the screen the trainer was looking at, not the whole page.
   * Fixed overlays (toasts, banners, docks) are left out: the capture paints
   * them from the top of the page, so they'd land on whatever is up there,
   * often the very thing being reported. One holding `target` stays. What is
   * marked `data-feedback-secret` (a member's access link) is never painted.
   */
  async function shoot(node: HTMLElement, kind: "element" | "page", target: Element): Promise<File | undefined> {
    if (node.closest("[data-feedback-secret]")) return undefined;
    try {
      const { domToPng, domToCanvas } = await import("modern-screenshot");
      const filter = (n: Node) =>
        !isFeedbackUi(n) &&
        !(n instanceof Element && n.matches("[data-feedback-secret]")) &&
        !(n instanceof Element && !n.contains(target) && getComputedStyle(n).position === "fixed");
      // Capture on the page canvas so dark-theme shots don't get a white backdrop.
      const backgroundColor = getComputedStyle(document.body).backgroundColor;
      let blob: Blob;
      if (kind === "element") {
        blob = await dataUrlToBlob(await domToPng(node, { scale: Math.min(window.devicePixelRatio, 2), backgroundColor, filter }));
      } else {
        const box = node.getBoundingClientRect();
        const scale = captureScale(box.width, box.height, window.devicePixelRatio);
        const full = await domToCanvas(node, { scale, backgroundColor, filter });
        const cut = visibleSlice(box, { width: window.innerWidth, height: window.innerHeight });
        const out = document.createElement("canvas");
        out.width = Math.round(cut.width * scale);
        out.height = Math.round(cut.height * scale);
        out.getContext("2d")?.drawImage(full, cut.x * scale, cut.y * scale, out.width, out.height, 0, 0, out.width, out.height);
        blob = await new Promise<Blob>((ok, fail) => out.toBlob((b) => (b ? ok(b) : fail(new Error("encode failed"))), "image/jpeg", 0.85));
      }
      return await compressImage(blob, { name: `${kind}.png` });
    } catch {
      // A failed (or too large) screenshot never blocks the comment itself.
      return undefined;
    }
  }

  async function send(anyway = false) {
    const el = selected;
    if (!el || !comment.trim() || !kind || sending || tray.busy) return;
    if (!anyway && !nudged && isThinTicket(kind, comment, report)) {
      nudged = nudging = true;
      return;
    }
    nudging = false;
    const filed = cleanReport(kind, report);
    sending = true;
    error = null;
    try {
      const context = buildContext(
        el,
        {
          path: here + page.url.search,
          routeId: page.route.id,
          params: page.params as Record<string, string>,
          data: page.data,
        },
        __APP_VERSION__,
        runtimeSnapshot(),
        filed,
      );
      const target = el as HTMLElement;
      // A small element (a heading, a chip) is shot inside a roomier ancestor, outlined.
      const frame = closeUpFrame(target);
      const elementShot =
        frame === target
          ? await shoot(target, "element", target)
          : await outlined(target, () => shoot(frame, "element", target));
      const pageShot = includePage ? await outlined(target, () => shoot(document.body, "page", target)) : undefined;
      const shots: CapturedShot[] = [
        ...(elementShot ? [{ kind: "element" as const, file: elementShot }] : []),
        ...(pageShot ? [{ kind: "page" as const, file: pageShot }] : []),
      ];
      const res = await feedbackApi.submit({ comment, kind, context, shots, uploads: tray.files });
      feedbackMode.sent += 1;
      showToast(`${res.handle} saved`);
      close();
    } catch (err) {
      error = err instanceof Error ? err.message : "Could not save feedback";
    } finally {
      sending = false;
    }
  }

  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function showToast(text: string) {
    toast = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = null), 2600);
  }

  function onFormKey(e: KeyboardEvent) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      send();
    }
  }

  const box = (r: DOMRect) => `left:${r.left}px; top:${r.top}px; width:${r.width}px; height:${r.height}px`;
</script>

<div class="fb" data-feedback-ui>
  <TicketPins
    active={feedbackMode.on && !onReviewPage}
    bind:openId={pinOpen}
    bind:unplaced
    reload={feedbackMode.sent}
    onopen={() => {
      close();
      showUnplaced = false;
    }}
  />

  {#if picking && hovered && hoverRect && hovered !== selected}
    <div class="outline hover" style={box(hoverRect)} aria-hidden="true">
      <span class="tag" class:below={hoverRect.top < 24}>{hoverLabel}</span>
    </div>
  {/if}

  {#if selected && selRect}
    <div class="outline picked" style={box(selRect)} aria-hidden="true"></div>
  {/if}

  {#if selected && formPos}
    <form
      class="pin"
      class:dropping={tray.dragging}
      style={formPos}
      bind:offsetHeight={pinH}
      aria-label="Leave feedback on this element"
      {@attach tray.zone}
      onsubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <div class="pin-head">
        <code class="src" title="Source of the selected element">{selLabel}</code>
        <button type="button" class="link" onclick={widen} title="Select the enclosing element">
          Select parent
        </button>
      </div>
      {#if selVia.length}
        <p class="via">in {selVia.join(" ← ")}</p>
      {/if}
      <InputNote
        id={NOTE_ID}
        label="Your feedback"
        hideLabel
        bind:value={comment}
        onkeydown={onFormKey}
        rows={4}
        maxRows={8}
        maxlength={5000}
        placeholder="What should change here?"
      />
      <KindFields
        bind:kind
        bind:report
        idPrefix="fb-pin"
        disabled={sending}
        nudge={nudging}
        onsendanyway={() => send(true)}
      />
      <label class="check">
        <input type="checkbox" bind:checked={includePage} />
        Attach a screenshot of the screen
      </label>
      <AttachmentInput {tray} disabled={sending} label="this feedback" />
      {#if error}
        <p class="err" role="alert">{error}</p>
      {/if}
      <div class="pin-actions">
        <span class="hint"><span class="mouse">⌘↵ to send · Esc to cancel</span></span>
        <button type="button" class="btn small" onclick={close}>Cancel</button>
        <button
          type="submit"
          class="btn small primary"
          disabled={!comment.trim() || !kind || sending || tray.busy}
          title={kind ? undefined : "Pick what it is first"}
        >
          {sending ? "Saving…" : "Send"}
        </button>
      </div>
    </form>
  {/if}

  <div
    class="bar"
    bind:this={barEl}
    class:on={feedbackMode.on}
    {@attach (el) => watchBottomBars(el, onlift)}
    role="toolbar"
    aria-label="Feedback mode"
  >
    {#if feedbackMode.on}
      <span class="live" aria-hidden="true"></span>
      <span class="title">Feedback</span>
      <div class="seg" role="group" aria-label="Click behaviour">
        <button type="button" aria-pressed={!feedbackMode.browsing} onclick={() => (feedbackMode.browsing = false)}>
          Pick
        </button>
        <button type="button" aria-pressed={feedbackMode.browsing} onclick={() => { feedbackMode.browsing = true; close(); }}>
          Use app
        </button>
      </div>
      <span class="status" role="status">
        {#if toast}
          <strong>{toast}</strong>
        {:else if feedbackMode.browsing || onReviewPage}
          <span class="mouse">Clicks work normally</span><span class="touch">Taps work normally</span>
        {:else}
          <span class="mouse">Click anything to comment</span><span class="touch">Tap anything to comment</span>
        {/if}
      </span>
      {#if feedbackMode.sent}
        <a class="count" href="/feedback" title="Review feedback">{feedbackMode.sent} sent</a>
      {/if}
      {#if unplaced.length && !onReviewPage}
        <button
          type="button"
          class="count unplaced-btn"
          aria-expanded={showUnplaced}
          title="Open feedback on this page whose element could not be found"
          onclick={() => (showUnplaced = !showUnplaced)}
        >
          {unplaced.length} not placed
        </button>
        {#if showUnplaced}
          <ul class="unplaced">
            {#each unplaced as u (u.id)}
              <li>
                <a href="/feedback#{feedbackHandle(u.number)}">
                  <code>{feedbackHandle(u.number)}</code>
                  <span>{u.comment}</span>
                </a>
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
      <button type="button" class="x" onclick={exit} aria-label="Leave feedback mode">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
      </button>
    {:else if !onReviewPage}
      <!-- The review page is the feedback tool itself: no launcher there. -->
      <button type="button" class="start" onclick={() => feedbackMode.set(true)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" /></svg>
        Feedback
      </button>
    {/if}
  </div>
</div>

<style>
  :global(html.feedback-picking body *) {
    cursor: crosshair !important;
  }
  :global(html.feedback-picking [data-feedback-ui] *) {
    cursor: auto !important;
  }
  :global(html.feedback-picking [data-feedback-ui] button),
  :global(html.feedback-picking [data-feedback-ui] a) {
    cursor: pointer !important;
  }

  .outline {
    position: fixed;
    pointer-events: none;
    z-index: 9998;
    border-radius: 4px;
  }
  .outline.hover {
    outline: 2px solid var(--blue);
    background: color-mix(in srgb, var(--blue) 6%, transparent);
  }
  .outline.picked {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
    background: color-mix(in srgb, var(--blue) 10%, transparent);
  }
  .tag {
    position: absolute;
    left: -2px;
    bottom: 100%;
    margin-bottom: 4px;
    background: var(--hover-ink);
    color: var(--on-ink);
    font: 500 11px/1 var(--font-mono);
    padding: 4px 6px;
    border-radius: 4px;
    white-space: nowrap;
  }
  .tag.below {
    bottom: auto;
    top: 100%;
    margin: 4px 0 0;
  }

  /* Width, place and max height come from placePin; past that it scrolls, so Send stays reachable. */
  .pin {
    position: fixed;
    z-index: 9999;
    box-sizing: border-box;
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 8px;
    box-shadow: var(--shadow-overlay);
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    font: 400 14px/1.5 var(--font-ui);
    color: var(--ink);
  }
  .pin.dropping {
    outline: 2px dashed var(--blue);
    outline-offset: -6px;
  }
  .pin-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .src {
    font: 500 12px/1.4 var(--font-mono);
    background: var(--chip-bg);
    border-radius: var(--radius);
    padding: 2px 6px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .link {
    background: none;
    border: 0;
    padding: 0;
    color: var(--blue);
    font: 500 12px/1.4 var(--font-ui);
    flex: none;
  }
  .link:hover {
    text-decoration: underline;
  }
  .via {
    margin: -4px 0 0;
    font: 400 12px/1.4 var(--font-mono);
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--muted);
  }
  .err {
    margin: 0;
    font-size: 12px;
    color: var(--bad);
  }
  /* A scrolling flex column must not squash its rows. */
  .pin > :global(*) {
    flex: none;
  }
  /* Send and Cancel stay pinned to the bottom edge while the form scrolls. */
  .pin-actions {
    position: sticky;
    bottom: -12px;
    margin: 0 -12px -12px;
    padding: 8px 12px 12px;
    background: var(--surface);
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .hint {
    margin-right: auto;
    font-size: 11px;
    color: var(--faint);
  }

  .bar {
    position: fixed;
    right: calc(16px + env(safe-area-inset-right));
    /* Rides above a bar docked to the bottom: found by watchBottomBars, or set by the page (lift.ts).
       Such a bar already clears the home indicator; with none, the inset itself is the floor. */
    bottom: calc(16px + max(var(--feedback-lift, 0px), var(--feedback-auto-lift, 0px), env(safe-area-inset-bottom)));
    z-index: 9999;
    display: flex;
    align-items: center;
    gap: 10px;
    font: 400 13px/1 var(--font-ui);
  }
  /* A page that docks its own Feedback button (the log sheet) hides the idle pill. */
  .bar:not(.on) { display: var(--feedback-idle, flex); }
  .bar.on {
    background: var(--hover-ink);
    color: var(--on-ink);
    border-radius: 99px;
    padding: 6px 6px 6px 14px;
    box-shadow: var(--shadow-overlay);
  }
  .start {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: var(--surface);
    color: var(--muted);
    border: 1px solid var(--line);
    border-radius: 99px;
    padding: 6px 12px;
    font: 500 12px/1 var(--font-ui);
    box-shadow: var(--shadow-overlay);
  }
  .start:hover {
    color: var(--ink);
    border-color: var(--line-strong);
  }
  svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .live {
    width: 8px;
    height: 8px;
    border-radius: 99px;
    background: var(--done-2);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--done-2) 25%, transparent);
  }
  .title {
    font-weight: 600;
  }
  .seg {
    display: inline-flex;
    background: color-mix(in srgb, var(--on-ink) 12%, transparent);
    border-radius: 99px;
    padding: 2px;
  }
  .seg button {
    background: none;
    border: 0;
    white-space: nowrap;
    color: color-mix(in srgb, var(--on-ink) 75%, transparent);
    font: 500 12px/1 var(--font-ui);
    padding: 5px 10px;
    border-radius: 99px;
  }
  .seg button[aria-pressed="true"] {
    background: var(--on-ink);
    color: var(--hover-ink);
  }
  .status {
    color: color-mix(in srgb, var(--on-ink) 75%, transparent);
  }
  .touch {
    display: none;
  }
  @media (hover: none) {
    .mouse {
      display: none;
    }
    .touch {
      display: inline;
    }
  }
  .status strong {
    color: var(--on-ink);
    font-weight: 600;
  }
  .count {
    color: var(--on-ink);
    font-weight: 600;
    font-size: 12px;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .unplaced-btn {
    background: none;
    border: 0;
    padding: 0;
    font: inherit;
    font-weight: 600;
    font-size: 12px;
    cursor: pointer;
  }
  .unplaced {
    position: absolute;
    right: 0;
    bottom: calc(100% + 8px);
    width: min(320px, calc(100vw - 16px));
    max-height: 50vh;
    overflow: auto;
    margin: 0;
    padding: 6px;
    list-style: none;
    background: var(--surface);
    color: var(--ink);
    border: 1px solid var(--line);
    border-radius: 8px;
    box-shadow: var(--shadow-overlay);
  }
  .unplaced a {
    display: flex;
    gap: 8px;
    align-items: baseline;
    padding: 6px 8px;
    border-radius: 6px;
    color: var(--ink);
    font: 400 13px/1.4 var(--font-ui);
    text-decoration: none;
  }
  .unplaced a:hover {
    background: var(--well-2);
  }
  .unplaced code {
    font: 600 12px/1 var(--font-mono);
    flex: none;
  }
  .unplaced span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .x {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 99px;
    border: 0;
    background: color-mix(in srgb, var(--on-ink) 12%, transparent);
    color: var(--on-ink);
  }
  .x:hover {
    background: color-mix(in srgb, var(--on-ink) 24%, transparent);
  }
  @media (pointer: coarse) {
    .x {
      width: 40px;
      height: 40px;
    }
    .seg button {
      padding: 10px 12px;
    }
    .start {
      min-height: 44px;
      padding: 0 14px;
    }
  }
  /* A phone: the bar spans the screen and the status takes a second row. */
  @media (max-width: 640px) {
    .bar.on {
      left: 8px;
      right: 8px;
      max-width: calc(100vw - 16px);
      box-sizing: border-box;
      flex-wrap: wrap;
      row-gap: 6px;
      border-radius: 20px;
      padding: 6px 6px 8px 14px;
    }
    .bar.on .x {
      margin-left: auto;
    }
    .bar.on .status {
      order: 1;
      flex: 1 0 100%;
      font-size: 12px;
      line-height: 1.3;
    }
    .unplaced {
      right: -6px;
    }
  }
  button:focus-visible,
  a:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }
</style>
