<script module lang="ts">
  import { defineMeta } from '@storybook/addon-svelte-csf';
  import ClientPortalPanel from './ClientPortalPanel.svelte';
  import { trainerClient } from '$lib/api/mock/data';
  import type { ClientPortalDto } from '$lib/api/types';

  const { Story } = defineMeta({
    title: 'Domain/ClientPortalPanel',
    component: ClientPortalPanel,
    parameters: {
      docs: {
        description: {
          component:
            "One member's portal on their Settings tab: turn it on, copy the access link or the LINE message, see Google sign-in and last seen, set what they can do, reset the link or turn it off. During an admin's “View as” the API leaves the link out, and the panel says so.",
        },
      },
    },
  });

  const status = (over: Partial<ClientPortalDto> = {}) => async (): Promise<ClientPortalDto> => ({
    enabled: true,
    link: 'https://app.example.com/me/link/sample-link-token',
    googleLinked: false,
    email: 'nattapong@example.com',
    lastSeenAt: '2026-12-24T03:20:00.000Z',
    permissions: { log: true, nextWeek: true, history: true },
    ...over,
  });
</script>

<Story name="On" args={{ client: trainerClient, load: status() }} />
<Story name="Off" args={{ client: trainerClient, load: status({ enabled: false, link: null, lastSeenAt: null }) }} />
<Story name="Link hidden while viewing as a trainer" args={{ client: trainerClient, load: status({ link: null, googleLinked: true }) }} />
