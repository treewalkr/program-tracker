<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import ReviewCard from './ReviewCard.svelte';
  import type { AiDraftDto, GenerationDto, ProgramDto } from '$lib/api/types';
  import { clients, exercises, programs } from '$lib/api/mock/data';

  const { Story } = defineMeta({
    title: 'Domain/Plan/ReviewCard',
    component: ReviewCard,
    parameters: {
      docs: {
        description: {
          component:
            "The review of an AI draft as a card in the plan chat (the canvas beside it keeps the draft's weeks): who drafted it, four figures, what changed since the version before, the checks with Go to week N, why, the summary for the member, How is this draft?, and the decision: Plans to start, Reject, Save as draft, Approve; then Activate now, Open program or Draft again. On a phone the decision row sticks to the bottom of the chat.",
        },
      },
    },
  });

  const maya = clients[0];
  const basis = programs[0];
  const catalogById = new Map(exercises.map((e) => [e.id, e]));
  const set = (n: number, reps: number, rpe: number) => ({ setNumber: n, type: 'working' as const, reps, amrap: false, targetRpe: rpe, restSeconds: 90 });
  const ex = (name: string, role: string, n: number, reps: number) => ({
    exerciseName: name,
    role: role as 'primary',
    prescribedSets: Array.from({ length: n }, (_, i) => set(i + 1, reps, 8)),
  });
  const week = (w: number, squatSets: number) => ({
    week: w,
    sessions: [
      { name: 'Lower', kind: 'exercises' as const, exercises: [ex('Back Squat', 'primary', squatSets, 5), ex('Romanian Deadlift', 'strength', 3, 8)] },
      { name: 'Upper', kind: 'exercises' as const, exercises: [ex('Landmine Press', 'primary', 4, 8), ex('Lat Pulldown', 'strength', 3, 10)] },
      { name: 'Lower', kind: 'exercises' as const, exercises: [ex('Deadlift', 'primary', 2, 5), ex('Plank', 'core', 2, 1)] },
      { name: 'Upper', kind: 'exercises' as const, exercises: [ex('Chin-up', 'primary', 3, 5), ex('Face Pull', 'accessory', 3, 15)] },
    ],
  });
  const draft = (squatSets: number): AiDraftDto => ({
    name: 'Strength Base B',
    rationale: 'Same 4-day split Maya has run. Squats step up on top sets; chin-ups lose a band level.',
    clientSummary: "Same 4-day split you've been running. Squats go up to 65kg on top sets. Everything else stays familiar.",
    weeks: [week(1, squatSets), week(2, squatSets), week(3, squatSets + 1), week(4, 2)],
  });
  const gen = (o: Partial<GenerationDto> = {}): GenerationDto => ({
    id: 'g-1',
    clientId: maya.id,
    basedOnProgramId: basis.id,
    kind: 'block',
    targetWeek: null,
    providerId: 'deepseek',
    model: 'deepseek-flash',
    effort: 'max',
    status: 'validated',
    draft: draft(3),
    error: null,
    parentGenerationId: null,
    revisionMessage: null,
    instructions: null,
    rejectReason: null,
    approvedProgramId: null,
    exampleProgramIds: [],
    createdAt: new Date(Date.now() - 4 * 60_000).toISOString(),
    ...o,
  });
  const v1 = gen();
  const v2 = gen({ id: 'g-2', parentGenerationId: 'g-1', draft: draft(4), revisionMessage: 'One more squat set', createdAt: new Date().toISOString() });
  const program = (status: 'draft' | 'active'): ProgramDto => ({ ...basis, id: 'pg-new', name: 'Strength Base B', status, startsOn: status === 'active' ? '2026-12-07' : null });
  const noop = () => {};
  const base = { client: maya, basis, catalogById, onapprove: noop, onreject: noop, onsave: noop, onactivate: noop, onagain: noop, onweek: noop, onplan: noop, onchanges: noop, onopenprogram: noop };
</script>

<Story name="Waiting for review (v2)" args={{ ...base, gen: v2, gens: [v1, v2], startsOn: '2026-12-07' }} />
<Story name="First draft" args={{ ...base, gen: v1, gens: [v1], startsOn: '2026-12-07' }} />
<Story name="Approve refused" args={{ ...base, gen: v1, gens: [v1], startsOn: '2026-12-07', error: 'This draft was already approved.' }} />
<Story
  name="Approved, not live"
  args={{ ...base, gen: { ...v1, status: 'approved', approvedProgramId: 'pg-new' }, gens: [v1], program: program('draft'), liveName: basis.name, startsOn: '2026-12-07' }}
/>
<Story
  name="Live"
  args={{ ...base, gen: { ...v1, status: 'approved', approvedProgramId: 'pg-new' }, gens: [v1], program: program('active'), archived: basis.name }}
/>
<Story name="Rejected" args={{ ...base, gen: { ...v1, status: 'rejected', rejectReason: 'Too much hinge volume' }, gens: [v1] }} />
