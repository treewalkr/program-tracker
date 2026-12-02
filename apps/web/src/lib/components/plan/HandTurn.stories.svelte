<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import HandTurn from './HandTurn.svelte';
  import type { ClientDto, ProgramDto } from '$lib/api/types';

  const { Story } = defineMeta({
    title: 'Domain/Plan/HandTurn',
    component: HandTurn,
    parameters: {
      docs: {
        description: {
          component:
            "The plan chat's reply to a hand-built start: a blank draft or Paste notes (a card that opens the canvas), Copy the last block (copied into a new draft program), the examples that fit the member (each Copy as a draft), and every scheme to start from (the member's fit first, each week a cell, Week by week for the shape and the table; Use this opens a blank draft on it).",
        },
      },
    },
  });

  const client = {
    id: 'cl-maya',
    name: 'Maya Chen',
    goals: 'Build strength and muscle',
    experience: 'intermediate',
    sessionsPerWeek: 3,
    trainingDays: [1, 3, 5],
  } as unknown as ClientDto;
  const block = {
    id: 'pg-maya-a',
    name: 'Strength Base A',
    description: null,
    status: 'active',
    createdAt: '2026-10-01T00:00:00Z',
    phasing: null,
    weeks: Array.from({ length: 6 }, (_, i) => ({ week: i + 1, sessions: [{ id: `s${i}a` }, { id: `s${i}b` }, { id: `s${i}c` }] })),
  } as unknown as ProgramDto;
  const base = { clientId: 'cl-maya', member: 'Maya', client, programs: [block], open: false, onopen: () => {}, onstart: () => {}, onprogram: () => {} };
</script>

<Story name="Blank draft" args={{ ...base, start: 'blank' }} />
<Story name="Paste notes" args={{ ...base, start: 'paste' }} />
<Story name="Copy the last block" args={{ ...base, start: 'copy' }} />
<Story name="Nothing to copy" args={{ ...base, programs: [], start: 'copy' }} />
<Story name="From an example" args={{ ...base, start: 'example' }} />
<Story name="Compare schemes" args={{ ...base, start: 'scheme' }} />
