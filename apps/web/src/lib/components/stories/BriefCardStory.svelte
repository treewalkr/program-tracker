<script lang="ts">
  import type { InstructionTemplateDto } from "$lib/api/types";
  import type { LedgerRow } from "$lib/generateForm";
  import { briefCheck, briefPreview, briefTemplates, type PlanBrief } from "$lib/plan/brief";
  import BriefCard from "../plan/BriefCard.svelte";

  /**
   * Story harness: a live brief card. The brief is local state, so the steppers, chips and note
   * work, and the size meter, the A/B hint and the button follow them as in the chat.
   */
  interface Props {
    start: PlanBrief;
    status?: "open" | "sending" | "sent" | "superseded";
    loading?: boolean;
    lead?: string;
    source?: string;
    standing?: string | null;
    programWeeks?: number;
    askedWeek?: number | null;
    kept?: number[];
    writes?: number[];
    tooLong?: boolean;
  }

  let { start, status = "open", loading = false, lead = "", source = "from the logs", standing = null, programWeeks = 0, askedWeek = null, kept = [], writes = [], tooLong = false }: Props = $props();

  const own: InstructionTemplateDto[] = [{ id: "t-fri", name: "No barbell Fridays", content: "No barbell work on Fridays.", updatedAt: "" }];
  const templates = briefTemplates(own);
  // svelte-ignore state_referenced_locally
  let brief = $state<PlanBrief>({ ...start });
  const check = $derived(briefCheck(brief, { templates, providerId: "deepseek", fill: brief.mode === "fill" ? { writes, tooLong } : null }));
  const ledger: LedgerRow[] = [
    { key: "Member", value: "Maya · intake, goals, limits", lamp: "green" },
    { key: "Logs", value: "24 sessions · last 8 weeks", lamp: "green" },
    { key: "Current block", value: "Strength Base A · week 6 of 6", lamp: "green" },
    { key: "Examples", value: "None picked", lamp: "gray" },
  ];
  let sent = $state(0);
</script>

<div class="frame">
  <BriefCard
    bind:brief
    {check}
    {templates}
    ledger={loading ? null : ledger}
    preview={briefPreview(brief, check, { direction: standing }, null)}
    firstName="Maya"
    {lead}
    {source}
    limitations="Right shoulder impingement — no barbell overhead pressing."
    {standing}
    {programWeeks}
    {askedWeek}
    {kept}
    {writes}
    {status}
    {loading}
    ongo={() => (sent += 1)}
  />
  <p class="out">Generate pressed: {sent}</p>
</div>

<style>
  .frame {
    max-width: 680px;
  }
  .out {
    font-size: 13px;
    color: var(--muted);
  }
</style>
