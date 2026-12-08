<script lang="ts">
  import { onMount, tick } from "svelte";
  import { page } from "$app/state";
  import { afterNavigate, goto } from "$app/navigation";
  import { planChatModeOf } from "$lib/api/auth";
  import { generateHref } from "$lib/planRoutes";
  import { featureOn } from "$lib/access";
  import { api, apiMode } from "$lib/api";
  import { memberCount } from "$lib/memberCount.svelte";
  import type { ExerciseDto } from "$lib/api/types";
  import ClientProfileFields from "$lib/components/ClientProfileFields.svelte";
  import ClientIdentityFields from "$lib/components/ClientIdentityFields.svelte";
  import { emailError, invalidBasics, emptyProfile, nameError, phonePayload, profilePayload } from "$lib/clientProfile";
  import { clearNewClientDraft, newClientDraftKey, readNewClientDraft, saveNewClientDraft } from "$lib/newClientDraft";
  import Button from "$lib/ui/Button.svelte";
  import Crumbs from "$lib/ui/Crumbs.svelte";
  import Note from "$lib/ui/Note.svelte";
  import PageHead from "$lib/ui/PageHead.svelte";
  import ProfileSection from "$lib/components/ProfileSection.svelte";
  import LeaveGuard from "$lib/ui/LeaveGuard.svelte";
  import { createLeaveGuard } from "$lib/leaveGuard.svelte";

  const session = page.data.session;
  // keyed by the account (a team's, inside one), so a draft never follows the person into another account
  const draftKey = newClientDraftKey(apiMode, session?.kind === "signedIn" ? (session.workspace?.id ?? session.trainer.id) : null);

  /** Which add button is running: "page" opens the client, "generate" goes on to draft their first program. */
  let saving = $state<"page" | "generate" | null>(null);
  /** Add & generate needs AI drafts (this account's features). */
  const aiDraft = $derived(featureOn(page.data.session, "aiDrafts"));
  let name = $state("");
  let email = $state("");
  let phone = $state("");
  let profile = $state(emptyProfile());
  /** Exercise catalog for the 1RM rows — they appear once it loads; the rest of the form works without it. */
  let catalog = $state<ExerciseDto[] | null>(null);
  let createError = $state<string | null>(null);
  /** Set by a submit attempt: shows every field error at once. */
  let attempted = $state(false);
  let restored = $state(false);
  /** Off until the stored draft has been read, and once the client is created. */
  let autosave = $state(false);
  /** True when the user arrived from another in-app page, so Back returns there. */
  let cameFromApp = false;
  const missing = $derived(nameError(name) ? "a name" : emailError(email) ? "a valid email" : null);
  const badBasics = $derived(invalidBasics(profile));
  const blank = JSON.stringify({ name: "", email: "", phone: "", profile: emptyProfile() });
  const typed = $derived(JSON.stringify({ name, email, phone, profile }) !== blank);

  const guard = createLeaveGuard({
    // off once Cancel or a successful add has let go of the form
    dirty: () => autosave && saving == null && typed,
    prompt: () => ({
      title: "Leave this new member?",
      body: "They aren't added yet. What you've entered stays as a draft on this device and comes back next time you open New member.",
      leaveLabel: "Leave, keep draft",
      danger: false,
    }),
  });

  /**
   * Bring a field the trainer must fix to the top of the screen and focus it.
   * Top, not nearest: the sticky add bar covers the bottom of a phone screen,
   * and any other invalid fields sit below this one.
   */
  function reveal(el: HTMLElement | null) {
    if (!el) return;
    el.focus({ preventScroll: true });
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
  }

  afterNavigate(({ from, type }) => {
    cameFromApp = type !== "enter" && from != null;
  });

  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    if (!autosave) return;
    const draft = $state.snapshot({ name, email, phone, profile });
    clearTimeout(saveTimer);
    // No teardown clear: a save still pending when the page closes must land.
    saveTimer = setTimeout(() => saveNewClientDraft(draftKey, draft), 300);
  });

  function reset() {
    name = "";
    email = "";
    phone = "";
    profile = emptyProfile();
    createError = null;
    attempted = false;
  }

  function discard() {
    clearTimeout(saveTimer);
    clearNewClientDraft(draftKey);
    reset();
    restored = false;
    document.getElementById("f-name")?.focus();
  }

  /** Cancel throws the form away — no confirm — and returns where the user came from. */
  function cancel() {
    autosave = false;
    clearTimeout(saveTimer);
    clearNewClientDraft(draftKey);
    if (cameFromApp) history.back();
    else goto("/clients");
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    // Enter in a field submits via the first submit button: "Add client".
    const then = (e.submitter as HTMLButtonElement | null)?.value === "generate" ? "generate" : "page";
    if (missing) {
      attempted = true;
      await tick();
      reveal(document.getElementById(nameError(name) ? "f-name" : "f-email"));
      return;
    }
    if (badBasics.length) {
      attempted = true;
      await tick();
      reveal(document.querySelector<HTMLElement>('.newclient [aria-invalid="true"]'));
      return;
    }
    saving = then;
    createError = null;
    try {
      const created = await api.createClient({ name: name.trim(), email: email.trim() || null, phone: phonePayload(phone), ...profilePayload(profile) });
      autosave = false;
      clearTimeout(saveTimer);
      clearNewClientDraft(draftKey);
      void memberCount.refresh(() => api.clients());
      goto(then === "generate" ? generateHref(planChatModeOf(page.data.session), created.id) : `/clients/${created.id}`);
    } catch (err) {
      createError = (err as Error).message;
    } finally {
      saving = null;
    }
  }

  onMount(() => {
    api.exercises().then(
      (list) => (catalog = list),
      () => {} // no catalog → no 1RM rows; they can be added later on the Profile tab
    );
    const draft = readNewClientDraft(draftKey);
    if (draft) {
      name = draft.name;
      email = draft.email;
      phone = draft.phone;
      profile = draft.profile;
      restored = true;
    }
    autosave = true;
    document.getElementById("f-name")?.focus();
  });
</script>

<LeaveGuard {guard} />

<svelte:head><title>New member · Program Tracker</title></svelte:head>

<Crumbs items={[{ href: "/clients", label: "Members" }, { label: "New member" }]} />
<PageHead title="New member" />

{#if restored}
  <Note tone="ok" role="status" class="draft-note">
    Draft restored ·
    <Button small variant="ghost" onclick={discard}>Discard</Button>
  </Note>
{/if}

<div
  class="newclient"
  role="presentation"
  onkeydown={(e) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    cancel();
  }}
>
  <form class="pf" onsubmit={submit} novalidate>
    <ProfileSection title="Contact" purpose="how you reach them">
      <ClientIdentityFields bind:name bind:email bind:phone idPrefix="f" showAll={attempted} />
    </ProfileSection>

    <ClientProfileFields bind:form={profile} idPrefix="f" compact1rm {catalog} />

    <div class="savebar addbar" role="region" aria-label="Add member">
      <span class="savemsg" role="status" aria-live="polite">
        {#if createError}<span class="err">Couldn't add the member — {createError}. Your entries are kept; try again.</span>
        {:else if attempted && missing}<span class="err">Add {missing} to continue</span>
        {:else if attempted && badBasics.length}<span class="err">Fix {badBasics.join(", ")} above to continue</span>
        {:else if aiDraft}<span class="addbar-hint">Add member opens their page · Add &amp; generate drafts their first program</span>{/if}
      </span>
      <span class="addbar-actions">
        <Button small variant="ghost" type="button" onclick={cancel}>Cancel</Button>
        <Button small variant={aiDraft ? "default" : "primary"} type="submit" name="then" value="page" disabled={saving != null}>{saving === "page" ? "Adding…" : "Add member"}</Button>
        {#if aiDraft}
          <Button small variant="primary" type="submit" name="then" value="generate" disabled={saving != null}>
            {saving === "generate" ? "Adding…" : "Add & generate program"}
          </Button>
        {/if}
      </span>
    </div>
  </form>
</div>

<style>
  .addbar { flex-wrap: wrap; row-gap: 8px; }
  /* A field revealed after a failed add clears the top edge (and the view-as bar). */
  .newclient :global(:is(input, select, textarea, button)) { scroll-margin-top: calc(var(--view-bar-h, 0px) + 16px); }
  .addbar-actions { display: flex; gap: 8px; margin-left: auto; }
  /* The column reaches the fixed Feedback launcher below ~1100px: sit above it. */
  @media (max-width: 1100px) { .addbar { bottom: 60px; } }
  @media (max-width: 700px) {
    /* Phones: the neutral hint gives way to the buttons; errors still show. */
    .addbar .savemsg { flex-basis: 100%; }
    .addbar .savemsg:has(.addbar-hint) { display: none; }
    .addbar-actions { flex: 1; flex-wrap: wrap; justify-content: flex-end; margin-left: 0; }
    .addbar-actions :global(.btn.primary) { order: -1; flex: 1 1 100%; justify-content: center; }
  }
  :global(.note.draft-note) { display: flex; align-items: center; gap: 6px; margin-bottom: 12px; }
</style>
