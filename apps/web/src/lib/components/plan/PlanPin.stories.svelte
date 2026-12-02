<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import PlanPin from './PlanPin.svelte';
  import { planPin, type PinInput } from '$lib/plan/pin';
  import type { GenerationDto, ProgramDto } from '$lib/api/types';

  const { Story } = defineMeta({
    title: 'Domain/Plan/PlanPin',
    component: PlanPin,
    parameters: {
      docs: {
        description: {
          component:
            "The plan chat's pin above the thread (and on the landing): where the member's plan stands, picked by `planPin`, first match wins. A build or a draft being written (Watch progress, Cancel, Cancelling… while a cancel is on its way); a draft ready (Review); an AI-approved or hand-made draft program not active yet (Open program, Activate); a draft cancelled on this visit; the live program (Open program), the title alone once the chat has messages.",
        },
      },
    },
  });

  const program = (o: Partial<ProgramDto>): ProgramDto =>
    ({ id: 'p-live', clientId: 'cl-maya', name: 'Strength Base A', status: 'active', createdAt: '2026-10-20T09:00:00Z', activatedAt: '2026-10-26T09:00:00Z', weeks: [], ...o }) as ProgramDto;
  const live = program({});
  const approvedDraft = program({ id: 'p-next', name: 'Strength Base B', status: 'draft', createdAt: '2026-12-01T09:00:00Z', activatedAt: null });
  const handDraft = program({ id: 'p-hand', name: 'Hike prep', status: 'draft', createdAt: '2026-12-01T09:00:00Z', activatedAt: null });
  const gen = (o: Partial<GenerationDto>): GenerationDto =>
    ({ id: 'g1', clientId: 'cl-maya', kind: 'block', targetWeek: null, providerId: 'mock', model: 'mock', status: 'validated', parentGenerationId: null, approvedProgramId: null, createdAt: '2026-12-01T09:00:00Z', ...o }) as GenerationDto;
  const v1 = gen({});
  const v2 = gen({ id: 'g2', parentGenerationId: 'g1', createdAt: '2026-12-01T10:00:00Z' });
  const approved = gen({ status: 'approved', approvedProgramId: 'p-next' });

  const base: PinInput = { firstName: 'Maya', building: null, writing: null, target: null, gens: [], programs: [live], cancelled: false, busy: false };
  const pin = (o: Partial<PinInput>) => planPin({ ...base, ...o })!;
  const noop = () => {};
  const on = { onwatch: noop, oncancel: noop, onreview: noop, onopen: noop, onactivate: noop };
</script>

<Story name="Building a version" args={{ pin: pin({ building: { next: 2 } }), ...on }} />
<!-- Cancel pressed once: a second press sends nothing. -->
<Story name="Building, cancelling" args={{ pin: pin({ building: { next: 2 } }), cancelling: true, ...on }} />
<Story name="Writing a draft" args={{ pin: pin({ writing: { what: 'the next block' } }), ...on }} />
<Story name="Draft ready" args={{ pin: pin({ target: v2, gens: [v1, v2] }), ...on }} />
<Story name="Approved, not active" args={{ pin: pin({ gens: [approved], programs: [live, approvedDraft] }), ...on }} />
<Story name="Approved, activating" args={{ pin: pin({ gens: [approved], programs: [live, approvedDraft] }), activating: true, ...on }} />
<Story name="Hand-made draft, not active" args={{ pin: pin({ programs: [live, handDraft] }), ...on }} />
<Story name="Cancelled" args={{ pin: pin({ programs: [], cancelled: true }), ...on }} />
<Story name="Live" args={{ pin: pin({}), ...on }} />
<!-- The chat has messages: the live pin is its title alone. -->
<Story name="Live, compact" args={{ pin: pin({ busy: true }), ...on }} />
<!-- The live program is open in the panel: Open program hides. -->
<Story name="Live, open in the panel" args={{ pin: pin({}), openProgramId: 'p-live', ...on }} />
