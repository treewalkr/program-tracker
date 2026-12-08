<script lang="ts">
  import { onMount } from "svelte";
  import { invalidateAll } from "$app/navigation";
  import { apiMode } from "$lib/api";
  import { adminApi, flagValueOf, type FeatureFlag, type FeatureFlagValues } from "$lib/api/admin";
  import { fmtDateTime } from "$lib/format";
  import Panel from "$lib/ui/Panel.svelte";
  import Note from "$lib/ui/Note.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import SkeletonPanel from "$lib/ui/SkeletonPanel.svelte";

  const live = apiMode === "live";

  type Choice<N extends FeatureFlag["name"]> = { value: FeatureFlagValues[N]; label: string };
  /** What each switch does, in the admin's words, and its choices (off first). */
  const INFO: { [N in FeatureFlag["name"]]: { label: string; help: { term?: string; text: string }[]; env: string; items: Choice<N>[] } } = {
    impersonation: {
      label: "View as trainer",
      help: [
        {
          text: "Open the app as a trainer to see what they reported — from a ticket or the Trainers list. Read-only for 30 minutes unless you allow edits; every view lands in that trainer's access log, and a view from a ticket leaves one line in its thread.",
        },
      ],
      env: "IMPERSONATION=off",
      items: [
        { value: "off", label: "Off" },
        { value: "on", label: "On" },
      ],
    },
    plan_chat: {
      label: "Plan chat",
      help: [
        { text: "How trainers build programs: the default for everyone. Platform → Trainers › Features can set one trainer apart, such as a pilot." },
        { term: "Old builder", text: "No Plan in the sidebar. AI Generate, Draft chat, Write program and the program page work as they always have." },
        { term: "Both", text: "Plan sits under Members in the sidebar, next to the old screens, which stay as they are." },
        {
          term: "Plan chat only",
          text: "Plan replaces the old screens: their buttons open the plan chat, and old links (bookmarks, draft-ready notices) open it on the same draft or program. A program with no member, such as a template, or an archived member's, still opens in the old builder.",
        },
      ],
      env: "PLAN_CHAT=off",
      items: [
        { value: "off", label: "Old builder" },
        { value: "both", label: "Both" },
        { value: "only", label: "Plan chat only" },
      ],
    },
    teams: {
      label: "Teams",
      help: [
        {
          text: "Studio teams: coaches work inside an owner's account, each signed in as themself, and switch between their own account and the teams they're in. You make teams and add members on Platform → Trainers.",
        },
        {
          term: "Off",
          text: "Everyone works in their own account. Someone set to work only in a team can't sign in to anything until it's back on, or until you make them a regular trainer.",
        },
      ],
      env: "TEAMS=off",
      items: [
        { value: "off", label: "Off" },
        { value: "on", label: "On" },
      ],
    },
  };

  /** undefined = loading, null = the API didn't answer. */
  let flags = $state<FeatureFlag[] | null | undefined>(undefined);
  let saving = $state<string | null>(null);
  let error = $state<string | null>(null);

  /** Optimistic: show the pick now, keep the server's answer, revert on error. */
  async function save<N extends FeatureFlag["name"]>(name: N, value: FeatureFlagValues[N]) {
    if (!flags) return;
    const prev = flags;
    // no `value` on the list: an older API (a rollback), which takes the on/off body
    const legacy = flags.find((f) => f.name === name)?.value === undefined;
    const on = value !== "off";
    flags = flags.map((f) => (f.name === name ? ({ ...f, value, stored: on, enabled: on && !f.killed } as FeatureFlag) : f));
    saving = name;
    error = null;
    try {
      const next = await adminApi.setFlag(name, value, legacy);
      flags = flags.map((f) => (f.name === next.name ? next : f));
      // the session carries the switches the rest of the app reads (the View as buttons)
      await invalidateAll();
    } catch (err) {
      flags = prev;
      error = (err as Error).message || "Could not save";
    } finally {
      saving = null;
    }
  }

  onMount(() => {
    if (!live) return;
    adminApi.flags().then(
      (f) => (flags = f),
      () => (flags = null),
    );
  });
</script>

{#if !live}
  <Note tone="warn">Features are switched on the server — use the live API to change them.</Note>
{:else if flags === undefined}
  <SkeletonPanel title="Features" height={96} />
{:else if flags === null}
  <Note tone="bad">Features aren't available right now.</Note>
{:else}
  <Panel title="Features" count={flags.length}>
    <ul class="flags">
      {#each flags as flag (flag.name)}
        {@const info = INFO[flag.name]}
        <li>
          <div class="what">
            <strong id="flag-{flag.name}">{info.label}</strong>
            {#each info.help as line, i (i)}<p class="muted">{#if line.term}<b>{line.term}:</b>{" "}{/if}{line.text}</p>{/each}
            {#if flag.killed}
              <p class="killed">
                Forced off on the server by <code>{info.env}</code> — your choice here applies once that's removed.
              </p>
            {:else if flag.updatedAt}
              <p class="muted when">Last changed {fmtDateTime(flag.updatedAt)}</p>
            {/if}
          </div>
          <Segmented
            items={info.items as Choice<FeatureFlag["name"]>[]}
            value={flagValueOf(flag)}
            label={info.label}
            disabled={saving === flag.name}
            onchange={(v) => save(flag.name, v)}
          />
        </li>
      {/each}
    </ul>
  </Panel>
  {#if error}<p class="err" role="alert">{error}</p>{/if}
{/if}

<style>
  .flags {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .flags li {
    display: flex;
    align-items: flex-start;
    gap: 24px;
    padding: 14px 16px;
    font-size: 13px;
  }
  .flags li + li {
    border-top: 1px solid var(--line-soft);
  }
  .what {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .what strong {
    font: 600 14px/1.3 var(--font-ui);
  }
  .muted {
    margin: 0;
    color: var(--muted);
    line-height: 1.5;
    max-width: 64ch;
  }
  .muted b {
    font-weight: 600;
    color: var(--ink);
  }
  .when {
    font-size: 12px;
  }
  .killed {
    margin: 2px 0 0;
    padding: 6px 10px;
    border: 1px solid var(--warn-line);
    border-radius: var(--radius);
    background: var(--warn-bg);
    color: var(--warn-ink);
    font-size: 12.5px;
    max-width: 64ch;
  }
  .killed code {
    font: 500 12px/1 var(--font-mono);
  }
  .err {
    color: var(--bad);
    font-size: 12px;
  }
  @media (max-width: 720px) {
    .flags li {
      flex-direction: column;
      gap: 10px;
    }
  }
</style>
