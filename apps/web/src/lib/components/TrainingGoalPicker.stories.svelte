<script module lang="ts">
  import { defineMeta } from "@storybook/addon-svelte-csf";
  import TrainingGoalPicker from "./TrainingGoalPicker.svelte";

  const { Story } = defineMeta({
    title: "Domain/TrainingGoalPicker",
    component: TrainingGoalPicker,
    parameters: {
      docs: {
        description: {
          component:
            "What a training block is for: a preset, the trainer's own goal, or none. Select 06 (search combobox) with the presets and the trainer's goals in two groups; a typed name that isn't a goal yet can be added in place. An archived goal shows only while it is the one picked.",
        },
      },
    },
  });
</script>

<script lang="ts">
  import { TRAINING_GOAL_PRESETS } from "@pt/shared";
  import { GoalList } from "$lib/goalList.svelte";
  import type { TrainingGoalDto } from "$lib/api/types";

  const rows: TrainingGoalDto[] = [
    ...TRAINING_GOAL_PRESETS.map((p) => ({ id: p.key, name: p.name, presetKey: p.key, archivedAt: null, usedIn: 0 })),
    { id: "run", name: "Return to running", presetKey: null, archivedAt: null, usedIn: 2 },
    { id: "wedding", name: "Wedding in June", presetKey: null, archivedAt: "2026-11-02T09:00:00Z", usedIn: 1 },
  ];
  /** One list for every story, as a page shares it: a goal added in one shows in the others. */
  const goals = new GoalList({
    trainingGoals: async () => rows,
    createTrainingGoal: async (name) => ({ id: name.toLowerCase(), name, presetKey: null, archivedAt: null, usedIn: 0 }),
  });
  void goals.ensure();
  const unread = new GoalList({
    trainingGoals: async () => Promise.reject(new Error("offline")),
    createTrainingGoal: async () => Promise.reject(new Error("offline")),
  });
  let none = $state<string | null>(null);
  let preset = $state<string | null>("hypertrophy");
  let custom = $state<string | null>("run");
  let archived = $state<string | null>("wedding");

</script>

<Story name="No goal" asChild>
  <div style="max-width: 340px; min-height: 380px"><TrainingGoalPicker {goals} value={none} onchange={(v) => (none = v)} canAdd /></div>
</Story>

<Story name="Preset" asChild>
  <div style="max-width: 340px; min-height: 380px"><TrainingGoalPicker {goals} value={preset} onchange={(v) => (preset = v)} canAdd /></div>
</Story>

<Story name="The trainer's own" asChild>
  <div style="max-width: 340px; min-height: 380px"><TrainingGoalPicker {goals} value={custom} onchange={(v) => (custom = v)} canAdd /></div>
</Story>

<Story name="Archived, still on this program" asChild>
  <div style="max-width: 340px; min-height: 380px"><TrainingGoalPicker {goals} value={archived} onchange={(v) => (archived = v)} canAdd /></div>
</Story>

<Story name="Goals couldn't be read" asChild>
  <!-- The picker keeps showing the program's goal by name, and can't be changed until the list loads. -->
  <div style="max-width: 340px"><TrainingGoalPicker goals={unread} value="hypertrophy" currentName="Hypertrophy" onchange={() => {}} /></div>
</Story>

<Story name="Not saved" asChild>
  <div style="max-width: 340px"><TrainingGoalPicker {goals} value="hypertrophy" onchange={() => {}} error="Couldn't save the goal. Try again." /></div>
</Story>
