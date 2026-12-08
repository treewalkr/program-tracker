<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import TrainerFeatures from './TrainerFeatures.svelte';
  import { FEATURE_VALUES, TRAINER_FEATURES, featureGlobals, resolveFeature, type TrainerFeature } from '@pt/shared';
  import type { TrainerFeatures as Features } from '$lib/api/admin';

  const { Story } = defineMeta({
    title: 'Domain/Admin/TrainerFeatures',
    component: TrainerFeatures,
    parameters: {
      docs: {
        description: {
          component:
            "One trainer's features on Platform → Trainers (admins with flags.manage): what they get now, why (everyone's default, set for them, or forced off on the server), and a Select 01 picker — Default or a value for this trainer alone. Loads when its row opens.",
        },
      },
    },
  });

  /** An in-memory trainer: `own` are their overrides, `killed` the env kill switches. */
  function fake(own: Partial<Record<TrainerFeature, string>>, killed: TrainerFeature[] = [], planChat: 'off' | 'both' | 'only' = 'off') {
    const g = featureGlobals(planChat);
    const view = (): Features => ({
      trainer: { id: 't1', name: 'Kai Tan' },
      features: TRAINER_FEATURES.map((f) => ({
        feature: f,
        value: resolveFeature(f, { killed: killed.includes(f), override: own[f], global: g[f] }),
        override: own[f] ?? null,
        global: g[f],
        killed: killed.includes(f),
        values: [...FEATURE_VALUES[f]],
        updatedAt: null,
      })),
    });
    return {
      load: async () => view(),
      save: async (_id: string, f: TrainerFeature, v: string | null) => {
        if (v === null) delete own[f];
        else own[f] = v;
        return view();
      },
    };
  }
</script>

<Story name="Everyone's default" args={{ trainerId: 't1', trainerName: 'Kai Tan', ...fake({}) }} />
<Story name="Set for one trainer" args={{ trainerId: 't1', trainerName: 'Kai Tan', ...fake({ imports: 'off', plan_chat: 'both' }) }} />
<Story name="Plan chat without AI drafts" args={{ trainerId: 't1', trainerName: 'Kai Tan', ...fake({ ai_drafts: 'off' }, [], 'only') }} />
<Story name="Forced off on the server" args={{ trainerId: 't1', trainerName: 'Kai Tan', ...fake({ client_portal: 'on' }, ['client_portal']) }} />
<Story name="Load failed" args={{ trainerId: 't1', trainerName: 'Kai Tan', load: async () => { throw new Error('network down'); }, save: async () => { throw new Error('network down'); } }} />
