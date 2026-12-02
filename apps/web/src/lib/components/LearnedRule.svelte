<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { api } from '$lib/api';
	import type { CoachingRuleDto } from '$lib/api/types';
	import type { ActiveRulesView } from '$lib/plan/rules';
	import ActiveRules from './ActiveRules.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import InputNote from '$lib/ui/InputNote.svelte';
	import LinkButton from '$lib/ui/LinkButton.svelte';
	import Pill from '$lib/ui/Pill.svelte';

	/**
	 * "Learned: … Keep for this member / all members · Edit wording · Dismiss" — the
	 * one gate between a note and every future prompt. A proposed rule does
	 * nothing until the trainer keeps it here (or on the Coaching rules page).
	 */
	interface Props {
		rule: CoachingRuleDto;
		/** The client the note was about; enables "Keep for <name>". */
		clientId?: string | null;
		clientName?: string | null;
		/**
		 * The member's active rules (`activeRulesFor`): a kept rule then opens them in the card
		 * ("Coaching rules · N"); without them it links to the Coaching rules page.
		 */
		activeRules?: ActiveRulesView | null;
		/**
		 * Inside a panel that already says the rule waits (Coaching rules' "Waiting for you"): no
		 * frame or heading row of its own, so it isn't a card in a card saying it twice.
		 */
		plain?: boolean;
		onchange?: (rule: CoachingRuleDto) => void;
	}

	let { rule: initial, clientId = null, clientName = null, activeRules = null, plain = false, onchange }: Props = $props();

	const RULE_MAX = 400;
	let rule = $state(untrack(() => initial));
	let editing = $state(false);
	let text = $state(untrack(() => initial.text));
	/** The wording before Edit wording, for Cancel. */
	let before = '';
	let busy = $state(false);
	let error = $state<string | null>(null);
	let rulesOpen = $state(false);

	const forClient = $derived(clientId ?? rule.clientId);
	const who = $derived(clientName ?? rule.clientName ?? 'this member');
	const uid = $props.id();

	let card = $state<HTMLElement | null>(null);

	/** Where focus goes once the button pressed is gone: the card's heading, the wording box, or the first Keep. */
	async function focusAfter(what: 'heading' | 'wording' | 'keep') {
		await tick();
		const el =
			what === 'heading'
				? card?.querySelector<HTMLElement>('h3')
				: what === 'wording'
					? document.getElementById(`${uid}-text`)
					: card?.querySelector<HTMLElement>('.foot button');
		el?.focus();
	}

	async function run(fn: () => Promise<CoachingRuleDto>) {
		busy = true;
		error = null;
		try {
			rule = await fn();
			editing = false;
			onchange?.(rule);
			void focusAfter('heading');
		} catch (err) {
			error = (err as Error).message || 'Not saved';
		} finally {
			busy = false;
		}
	}

	const keep = (scope: 'client' | 'always') =>
		run(() =>
			api.confirmCoachingRule(rule.id, {
				scope,
				...(scope === 'client' && forClient ? { clientId: forClient } : {}),
				...(text.trim() && text.trim() !== rule.text ? { text: text.trim() } : {})
			})
		);

	function edit() {
		before = text;
		editing = true;
		void focusAfter('wording');
	}

	function endEdit(keepWording: boolean) {
		if (!keepWording) text = before;
		editing = false;
		void focusAfter('keep');
	}
</script>

<section class="learned" class:plain aria-labelledby="{uid}-h" bind:this={card}>
	{#if plain}
		<h3 id="{uid}-h" class="sr-only" tabindex="-1">Learned rule</h3>
	{:else}
		<header class="head">
			<h3 id="{uid}-h" tabindex="-1"><Icon name="sparkle" />Learned</h3>
			<span class="grow"></span>
			{#if rule.status === 'proposed'}
				<Pill tone="warn">Waiting for you</Pill>
			{:else if rule.status === 'active'}
				<Pill tone="good"><Icon name="check" />Kept for {!rule.clientId ? 'all members' : rule.clientId === clientId ? who : (rule.clientName ?? who)}</Pill>
			{:else}
				<Pill>Dismissed</Pill>
			{/if}
		</header>
	{/if}

	{#if rule.status === 'proposed' && editing}
		<div class="edit">
			<InputNote
				label="Rule wording"
				id="{uid}-text"
				rows={2}
				maxRows={6}
				maxlength={RULE_MAX}
				countFrom={0}
				bind:value={text}
				onkeydown={(e) => {
					if (e.key === 'Escape') endEdit(false);
				}}
			/>
			<div class="acts">
				<Button small variant="primary" disabled={text.trim().length < 3} onclick={() => endEdit(true)}>Save wording</Button>
				<Button small onclick={() => endEdit(false)}>Cancel</Button>
			</div>
		</div>
	{:else}
		<p class="body"><q class="rule">{rule.status === 'proposed' ? text : rule.text}</q></p>
	{/if}

	{#if rule.status === 'proposed' && !editing}
		<div class="foot decide">
			{#if forClient}
				<Button small disabled={busy || text.trim().length < 3} onclick={() => keep('client')}>Keep for {who}</Button>
			{/if}
			<Button small disabled={busy || text.trim().length < 3} onclick={() => keep('always')}>Keep for all members</Button>
			<Button small variant="ghost" disabled={busy} onclick={edit}>Edit wording</Button>
			<Button small variant="ghost" disabled={busy} onclick={() => run(() => api.dismissCoachingRule(rule.id))}>Dismiss</Button>
			{#if error}<span class="err" role="alert">{error}</span>{/if}
		</div>
		<p class="fine">Nothing changes in later drafts until you keep it.</p>
	{:else if rule.status === 'active'}
		<div class="foot">
			{#if activeRules}
				<LinkButton aria-expanded={rulesOpen} onclick={() => (rulesOpen = !rulesOpen)}>Coaching rules · {activeRules.count}</LinkButton>
			{:else}
				<a class="manage" href="/rules">Coaching rules →</a>
			{/if}
		</div>
		{#if rulesOpen && activeRules}
			<div class="list"><ActiveRules all={activeRules.all} member={activeRules.member} left={activeRules.left} name={who} /></div>
		{/if}
	{:else if rule.status === 'retired'}
		<p class="fine">Later drafts won't use it.</p>
	{/if}
</section>

<style>
	.learned {
		max-width: 560px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--bg);
		overflow: hidden;
		font-size: 13px;
		min-width: 0;
	}
	.plain {
		max-width: none;
		border: 0;
		border-radius: 0;
		background: none;
		overflow: visible;
	}
	.plain .body,
	.plain .edit,
	.plain .foot,
	.plain .fine,
	.plain .list {
		padding-inline: 0;
	}
	.plain .body {
		padding-top: 0;
	}
	.plain .foot {
		padding-bottom: 6px;
		border-top: 0;
	}
	.plain .fine {
		padding-bottom: 0;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		padding: 10px 14px;
		background: var(--well);
		border-bottom: 1px solid var(--line);
	}
	.head h3 {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin: 0;
		font: 600 13px/1.3 var(--font-ui);
	}
	.head h3:focus {
		outline: none;
	}
	.head h3:focus-visible {
		border-radius: 4px;
		box-shadow: 0 0 0 3px var(--focus);
	}
	.head h3 :global(svg) {
		width: 13px;
		height: 13px;
		color: var(--blue);
	}
	.head :global(.pill svg) {
		width: 11px;
		height: 11px;
		margin-right: 3px;
	}
	.grow {
		flex: 1;
	}
	.body {
		margin: 0;
		padding: 12px 14px;
		line-height: 1.55;
		overflow-wrap: anywhere;
	}
	.rule {
		font: 500 13px/1.5 var(--font-ui);
		color: var(--ink);
		quotes: '“' '”';
	}
	.edit {
		display: grid;
		gap: 8px;
		padding: 12px 14px;
	}
	.acts,
	.foot {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	.foot {
		padding: 10px 14px;
		border-top: 1px solid var(--line-soft);
	}
	/* The four actions fit one line in the plan chat's column beside the canvas (~445px), as in the
	   mock: its 10px small-button sides, a tighter gap, and less side room on the boxless Edit
	   wording / Dismiss. */
	.foot.decide {
		gap: 6px;
	}
	.foot.decide :global(.btn) {
		padding-inline: 10px;
	}
	.foot.decide :global(.btn.ghost) {
		padding-inline: 6px;
	}
	.fine {
		margin: 0;
		padding: 0 14px 12px;
		font-size: 12px;
		color: var(--faint);
	}
	.foot + .fine {
		padding-top: 0;
	}
	.list {
		padding: 0 14px 12px;
	}
	.manage {
		font-size: 12px;
	}
	.err {
		font-size: 12px;
		font-weight: 500;
		color: var(--bad);
	}
</style>
