<script lang="ts">
  import { PORTAL_PERMISSIONS, type PortalPermission, type PortalPermissionSet } from "@pt/shared";
  import { api } from "$lib/api";
  import Note from "$lib/ui/Note.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";

  /**
   * What one member may see and do in their portal: three on/off switches,
   * each saved on its own as soon as it's flipped. Applies on the member's next
   * request — no sign-out, no turning the portal off and on.
   */
  interface Props {
    clientId: string;
    firstName: string;
    permissions: PortalPermissionSet;
    /** The saved set, so the panel keeps its copy in step. */
    onsaved?: (permissions: PortalPermissionSet) => void;
  }

  let { clientId, firstName, permissions, onsaved }: Props = $props();

  const INFO: Record<PortalPermission, { label: string; help: string }> = {
    log: { label: "Log sessions", help: "Log a session and remove their own log. Off: you log for them." },
    nextWeek: { label: "See next week", help: "Next week's plan, once you've planned it." },
    history: { label: "Progress tab", help: "Recent cardio, your feedback on it and their VO₂max trend." },
  };
  const CHOICES = [
    { value: "on", label: "On" },
    { value: "off", label: "Off" },
  ] as const;

  let saving = $state<PortalPermission | null>(null);
  let error = $state<string | null>(null);
  /** The switch shows the change at once; a failed save puts it back. */
  let shown = $derived<PortalPermissionSet>({ ...permissions });

  async function save(key: PortalPermission, on: boolean) {
    if (shown[key] === on) return;
    const before = shown;
    shown = { ...shown, [key]: on };
    saving = key;
    error = null;
    try {
      const saved = await api.setClientPortalPermissions(clientId, { [key]: on });
      shown = saved.permissions;
      onsaved?.(saved.permissions);
    } catch (e) {
      shown = before;
      error = (e as Error).message || "Could not save";
    } finally {
      saving = null;
    }
  }
</script>

<div class="perms" role="group" aria-labelledby="portal-perms-h">
  <p class="label" id="portal-perms-h">What {firstName} can do</p>
  <ul>
    {#each PORTAL_PERMISSIONS as key (key)}
      <li>
        <div class="what">
          <strong>{INFO[key].label}</strong>
          <span class="muted">{INFO[key].help}</span>
        </div>
        <Segmented
          label={INFO[key].label}
          items={[...CHOICES]}
          value={shown[key] ? "on" : "off"}
          disabled={saving !== null}
          onchange={(v) => save(key, v === "on")}
        />
      </li>
    {/each}
  </ul>
  {#if error}<Note tone="bad" role="alert">{error}</Note>{/if}
</div>

<style>
  .perms { display: grid; gap: 6px; min-width: 0; }
  .perms .label { margin: 0; }
  ul { list-style: none; margin: 0; padding: 0; border: 1px solid var(--line); border-radius: var(--radius); }
  li { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 10px 12px; min-width: 0; }
  li + li { border-top: 1px solid var(--line-soft); }
  .what { display: grid; gap: 2px; min-width: 0; font-size: 13px; }
  .muted { color: var(--muted); font-size: 12px; text-wrap: pretty; }
  li :global([role="radio"]) { min-height: 32px; min-width: 44px; }
  /* a phone: the switch drops under its words */
  @media (max-width: 520px) {
    li { flex-direction: column; align-items: flex-start; gap: 8px; }
  }
</style>
