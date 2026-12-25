<script lang="ts">
  import type { CoachingRuleDto, InstructionTemplateDto } from "$lib/api/types";
  import type { LedgerRow } from "$lib/generateForm";
  import { briefCheck, briefGoalId, briefGoalName, briefPreview, briefSchemes, briefTemplates, type BriefProfile, type PlanBrief } from "$lib/plan/brief";
  import { TRAINING_GOAL_PRESETS } from "@pt/shared";
  import { GoalList } from "$lib/goalList.svelte";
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
    /** Save note as template, and the member's coaching rules under Read rules. */
    rules?: boolean;
    /** The member's profile schedule, shown read-only. */
    schedule?: Pick<BriefProfile, "sessionsPerWeek" | "trainingDays">;
  }

  let { start, status = "open", loading = false, lead = "", source = "from the logs", standing = null, programWeeks = 0, askedWeek = null, kept = [], writes = [], tooLong = false, rules = false, schedule = { sessionsPerWeek: 4, trainingDays: [1, 2, 4, 6] } }: Props = $props();

  let own = $state<InstructionTemplateDto[]>([{ id: "t-fri", name: "No barbell Fridays", content: "No barbell work on Fridays.", updatedAt: "" }]);
  const templates = $derived(briefTemplates(own));
  const kept1: CoachingRuleDto = {
    id: "r1",
    clientId: "cl-maya",
    clientName: "Maya Chen",
    text: "Swap the back squat for a front squat in every week.",
    category: "style",
    status: "active",
    source: "chat",
    appliedCount: 0,
    violatedCount: 0,
    createdAt: "2026-12-02T10:00:00.000Z",
    updatedAt: "2026-12-02T10:00:00.000Z",
  };
  const coaching = { all: [], member: [kept1], count: 1, left: 0 };
  async function saveTemplate(input: { name: string; content: string }) {
    const tpl = { id: `t-${own.length}`, name: input.name, content: input.content, updatedAt: "" };
    own = [...own, tpl];
    return tpl;
  }
  // svelte-ignore state_referenced_locally
  let brief = $state<PlanBrief>({ ...start });
  const check = $derived(briefCheck(brief, { templates, providerId: "deepseek", fill: brief.mode === "fill" ? { writes, tooLong } : null }));
  const ledger: LedgerRow[] = [
    { key: "Member", value: "Maya · intake, goals, limits", lamp: "green" },
    { key: "Logs", value: "24 sessions · last 8 weeks", lamp: "green" },
    { key: "Current block", value: "Strength Base A · week 6 of 6", lamp: "green" },
    { key: "Examples", value: "None picked", lamp: "gray" },
  ];
  const goals = new GoalList({
    trainingGoals: async () => TRAINING_GOAL_PRESETS.map((p) => ({ id: p.key, name: p.name, presetKey: p.key, archivedAt: null, usedIn: 0 })),
    createTrainingGoal: async (name) => ({ id: name, name, presetKey: null, archivedAt: null, usedIn: 0 }),
  });
  void goals.ensure();
  const current = { goalId: "max_strength", goalName: "Max strength" };
  let sent = $state(0);
</script>

<div class="frame">
  <BriefCard
    bind:brief
    {check}
    {templates}
    ledger={loading ? null : ledger}
    {goals}
    goaladd
    goalId={briefGoalId(brief, current)}
    goalName={briefGoalName(brief, current, goals.list)}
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
    coaching={rules ? coaching : null}
    onsavetemplate={rules ? saveTemplate : undefined}
    schemes={briefSchemes([], [])}
    evidence={brief.mode === "block" ? [
      { label: "Squat e1RM", value: "+6 kg", tone: "good", src: "118 → 124 kg" },
      { label: "Sessions", value: "16 / 18", tone: "", src: "through week 6" },
      { label: "Avg RPE", value: "7.4", tone: "", src: "6 weeks logged" },
    ] : []}
    {schedule}
    profileHref="#profile"
    starters={["Push the main lift's volume, keep the rest at maintenance", "Swap anything rated above RPE 9", "Same structure, next block"]}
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
