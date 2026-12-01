<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import DraftCard from './DraftCard.svelte';
  import type { AiDraftDto, GenerationDto } from '$lib/api/types';

  const { Story } = defineMeta({
    title: 'Domain/Plan/DraftCard',
    component: DraftCard,
    parameters: {
      docs: {
        description: {
          component:
            'An AI draft in the plan chat. Writing: the weeks wait, with the elapsed time, the model and Cancel (every week arrives at once). Written: the weeks fill and the card opens the draft beside the chat; it follows the newest version. Failed: why, the model, nothing saved, and Try again. Cancelled: one line.',
        },
      },
    },
  });

  const session = (name: string) => ({ name, exercises: [] });
  const draft = (name: string, weeks: number[]): AiDraftDto => ({
    name,
    rationale: '',
    clientSummary: '',
    weeks: weeks.map((week) => ({ week, sessions: [session('Lower'), session('Upper'), session('Lower'), session('Upper')] })),
  });
  const gen = (o: Partial<GenerationDto> = {}): GenerationDto => ({
    id: 'g-1',
    clientId: 'cl-maya',
    basedOnProgramId: null,
    kind: 'block',
    targetWeek: null,
    providerId: 'deepseek',
    model: 'deepseek-flash',
    status: 'validated',
    draft: draft('Strength Base B', [1, 2, 3, 4, 5, 6]),
    error: null,
    parentGenerationId: null,
    revisionMessage: null,
    instructions: null,
    rejectReason: null,
    approvedProgramId: null,
    exampleProgramIds: [],
    createdAt: new Date(Date.now() - 23_000).toISOString(),
    ...o,
  });

  const written = gen();
  const v2 = gen({ id: 'g-2', parentGenerationId: 'g-1' });
  const writing = gen({ status: 'pending', draft: null });
  const failed = gen({ status: 'failed_provider', draft: null, error: 'The model stopped responding before the draft was finished.' });
  const cancelled = gen({ status: 'cancelled', draft: null });
  const week = gen({ kind: 'week', targetWeek: 3, draft: draft('Week 3', [3]) });
  const fillWriting = gen({ kind: 'fill', status: 'pending', draft: null });
  const noop = () => {};
  const common = { providerLabel: 'DeepSeek', onopen: noop, oncancel: noop, onretry: noop, onbrief: noop };
</script>

<Story name="Written" args={{ ...common, generation: written, latest: written, version: 1, weeks: [1, 2, 3, 4, 5, 6] }} />
<Story name="Open beside, v2" args={{ ...common, generation: written, latest: v2, version: 2, open: true }} />
<Story name="Writing" args={{ ...common, generation: writing, latest: writing, version: 1, weeks: [1, 2, 3, 4, 5, 6] }} />
<Story name="Cancelling" args={{ ...common, generation: writing, latest: writing, version: 1, weeks: [1, 2, 3, 4, 5, 6], cancelling: true }} />
<Story name="Failed" args={{ ...common, generation: failed, latest: failed, version: 1, weeks: [1, 2, 3, 4] }} />
<Story name="Cancelled" args={{ ...common, generation: cancelled, latest: cancelled, version: 1 }} />
<Story name="One week of a live block" args={{ ...common, generation: week, latest: week, version: 1, programName: 'Hypertrophy Block 2' }} />
<Story name="Filling the rest" args={{ ...common, generation: fillWriting, latest: fillWriting, version: 1, weeks: [3, 4, 5, 6], programName: 'Hypertrophy Block 2' }} />
