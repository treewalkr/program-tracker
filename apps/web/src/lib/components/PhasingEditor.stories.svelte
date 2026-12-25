<script module lang="ts">
  import { defineMeta } from "@storybook/addon-svelte-csf";
  import PhasingEditor from "./PhasingEditor.svelte";
  import type { ProgramPhasingDto, ProgramWeekDto } from "$lib/api/types";

  const { Story } = defineMeta({
    title: "Domain/PhasingEditor",
    component: PhasingEditor,
    parameters: {
      docs: {
        description: {
          component: "Periodization plan (phasing) editor with week directives, metric targets, and planned weeks display.",
        },
      },
    },
  });
</script>

<script lang="ts">
  let samplePhasing = $state<ProgramPhasingDto | null>({
    plannedWeeks: 4,
    phase: "accumulation",
    nextPhase: "intensification",
    weeks: [
      { week: 1, directive: "base" },
      { week: 2, directive: "+volume", target: { metric: "overall_volume", deltaPercent: 5 } },
      { week: 3, directive: "+intensity", target: { metric: "intensity", deltaPercent: 2.5 } },
      { week: 4, directive: "deload" },
    ],
  });

  /** Four written weeks with +2.5 kg a week; W2 has logs, so Preview progression keeps it and writes W3–W4. */
  let rulesPhasing = $state<ProgramPhasingDto | null>({
    plannedWeeks: 4,
    phase: "accumulation",
    weeks: [1, 2, 3, 4].map((week) => ({ week, directive: week === 1 ? ("base" as const) : ("+intensity" as const), ...(week > 1 ? { progression: { kind: "kg" as const, amount: 2.5 } } : {}) })),
  });
  let writtenWeeks = $state<ProgramWeekDto[]>(
    [1, 2, 3, 4].map((week) => ({
      week,
      sessions: [
        {
          id: `s${week}`,
          name: "Lower",
          seq: 1,
          order: 0,
          kind: "exercises" as const,
          exercises: [{ id: `e${week}`, exerciseId: "ex-squat", exerciseName: "Back Squat", order: 0, prescribedSets: [{ setNumber: 1, type: "working" as const, reps: 5, amrap: false, targetWeightKg: 100 }] }],
        },
      ],
    })),
  );

  let nullPhasing = $state<ProgramPhasingDto | null>(null);

  /** Planned ahead: eight plan rows over six written weeks. */
  let aheadPhasing = $state<ProgramPhasingDto | null>({
    plannedWeeks: 8,
    phase: "accumulation",
    nextPhase: "intensification",
    weeks: Array.from({ length: 8 }, (_, i) => ({ week: i + 1, directive: i === 7 ? ("deload" as const) : i === 0 ? ("base" as const) : ("+volume" as const) })),
  });
</script>

<Story name="Active Phasing" asChild>
  <PhasingEditor bind:phasing={samplePhasing} weeksCount={4} />
</Story>

<Story name="Plan longer than the written weeks" asChild>
  <PhasingEditor bind:phasing={aheadPhasing} weeksCount={6} />
</Story>

<Story name="Preview progression with a logged week" asChild>
  <PhasingEditor bind:phasing={rulesPhasing} weeksCount={4} weeks={writtenWeeks} hasLogs={(w) => w === 2} onapply={(next) => (writtenWeeks = next)} />
</Story>

<Story name="Disabled Phasing" asChild>
  <PhasingEditor bind:phasing={nullPhasing} weeksCount={4} />
</Story>
