<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { NOTE_SCOPES, NOTE_SCOPE_LABELS, anchorText } from '@pt/shared';
	import { api } from '$lib/api';
	import type {
		CoachingRuleDto,
		LlmNoteDto,
		LlmSubjectKindDto,
		NoteAnchorDto,
		NoteScopeDto
	} from '$lib/api/types';
	import Button from '$lib/ui/Button.svelte';
	import CloseButton from '$lib/ui/CloseButton.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import InputField from '$lib/ui/InputField.svelte';
	import InputNote from '$lib/ui/InputNote.svelte';
	import SelectField from '$lib/ui/SelectField.svelte';
	import ToggleChip from '$lib/ui/ToggleChip.svelte';
	import LearnedRule from './LearnedRule.svelte';

	/**
	 * A note pinned to one part of an AI output: what's off, what to do
	 * instead, and whether it should apply again. Scope other than "Just this
	 * once" asks the AI for a rule, which waits for the trainer's OK below.
	 * On a draft, "Apply to this draft" turns the note into the next version.
	 */
	interface Props {
		subjectKind: LlmSubjectKindDto;
		subjectId: string;
		anchor: NoteAnchorDto;
		clientId?: string | null;
		clientName?: string | null;
		/** What quoted words were picked from, for the heading: "this reply" (the default), "this draft". */
		noun?: string;
		/**
		 * The trainer's coaching rules, when the page already has them (for "Broke a rule?"); the
		 * editor reads them itself when not given.
		 */
		rules?: CoachingRuleDto[] | null;
		/** Offer "Apply to this draft" after saving (drafts that can still be revised). */
		onapply?: (note: LlmNoteDto) => Promise<void>;
		onsaved?: (note: LlmNoteDto) => void;
		/**
		 * The page shows the proposed rule itself (the plan chat's thread card): it gets the rule here,
		 * and the editor says where to find it instead of showing a second card.
		 */
		onlearned?: (rule: CoachingRuleDto) => void;
		onclose: () => void;
	}

	let { subjectKind, subjectId, anchor, clientId = null, clientName = null, noun = 'this reply', rules: given = null, onapply, onsaved, onlearned, onclose }: Props = $props();

	let comment = $state('');
	let correction = $state('');
	let scope = $state<NoteScopeDto>('once');
	let brokeRuleId = $state('');
	let fetched = $state<CoachingRuleDto[]>([]);
	/** The active rules this member's drafts get: the ones a note can say were broken. */
	const rules = $derived((given ?? fetched).filter((r) => r.status === 'active' && (r.clientId === null || r.clientId === clientId)));
	let saving = $state(false);
	let applying = $state(false);
	let error = $state<string | null>(null);
	let saved = $state<LlmNoteDto | null>(null);
	let learned = $state<CoachingRuleDto | null>(null);
	let ruleError = $state<string | null>(null);
	let applied = $state(false);

	const where = $derived(anchorText(anchor));
	const canSave = $derived(!saving && (comment.trim().length > 0 || correction.trim().length > 0));
	const uid = $props.id();

	const ruleOptions = $derived([
		{ value: '', label: 'No' },
		...rules.map((r) => ({ value: r.id, label: r.text.length > 80 ? `${r.text.slice(0, 77)}…` : r.text }))
	]);

	onMount(() => {
		document.getElementById(`${uid}-comment`)?.focus();
		if (given) return;
		api
			.coachingRules()
			.then((all) => (fetched = all))
			.catch(() => {});
	});

	/** The scope chips say how long a note lasts, as in the mock: "Maya from now on". */
	const scopeLabel = (s: NoteScopeDto) =>
		s === 'client' ? `${clientName ?? 'This member'} from now on` : s === 'always' ? 'All members from now on' : NOTE_SCOPE_LABELS[s];

	async function save() {
		if (!canSave) return;
		saving = true;
		error = null;
		try {
			const res = await api.addNote({
				subjectKind,
				subjectId,
				anchor,
				comment: comment.trim(),
				...(correction.trim() ? { correction: correction.trim() } : {}),
				scope,
				...(brokeRuleId ? { violatedRuleId: brokeRuleId } : {})
			});
			saved = res.note;
			learned = res.rule;
			ruleError = res.ruleError;
			if (res.rule) onlearned?.(res.rule);
			onsaved?.(res.note);
			// The form is gone: focus the saved note, which says what was kept.
			await tick();
			document.getElementById(`${uid}-saved`)?.focus();
		} catch (err) {
			error = (err as Error).message || 'Not saved';
		} finally {
			saving = false;
		}
	}

	function escape(e: KeyboardEvent) {
		if (e.key === 'Escape') onclose();
	}

	async function apply() {
		if (!saved || !onapply) return;
		applying = true;
		error = null;
		try {
			await onapply(saved);
			applied = true;
			await tick();
			document.getElementById(`${uid}-applied`)?.focus();
		} catch (err) {
			error = (err as Error).message || 'Could not apply';
		} finally {
			applying = false;
		}
	}
</script>

<div class="note-ed" role="group" aria-labelledby="{uid}-where">
	<div class="top">
		<Icon name="comment" />
		<span id="{uid}-where" class="where">{#if anchor.type === 'text'}Note on {noun}{:else}Note on <strong>{where}</strong>{/if}</span>
		<CloseButton small label="Close note" onclick={onclose} />
	</div>
	{#if anchor.type === 'text'}<blockquote class="quote">{anchor.quote}</blockquote>{/if}

	{#if !saved}
		<form
			class="body"
			onsubmit={(e) => {
				e.preventDefault();
				void save();
			}}
		>
			<InputNote
				label="What's off?"
				id="{uid}-comment"
				rows={2}
				maxlength={2000}
				placeholder="Too heavy right after a deload week"
				bind:value={comment}
				onkeydown={escape}
			/>
			<InputField label="What instead" optional maxlength={2000} placeholder="Belt squat 3×8 @ RPE 7" bind:value={correction} onkeydown={escape} />
			<div class="field">
				<span class="lbl" id="{uid}-scope">Should it apply again?</span>
				<div class="chips" role="group" aria-labelledby="{uid}-scope">
					{#each NOTE_SCOPES as s (s)}
						{#if s !== 'client' || clientId}
							<ToggleChip on={scope === s} onclick={() => (scope = s)}>
								{scopeLabel(s)}
							</ToggleChip>
						{/if}
					{/each}
				</div>
				{#if scope !== 'once'}<span class="hint">The AI suggests a rule from this note. You confirm it before any draft uses it.</span>{/if}
			</div>
			{#if rules.length > 0}
				<SelectField label="Broke a rule? (optional)" maxWidth="none" options={ruleOptions} bind:value={brokeRuleId} />
			{/if}
			<div class="actions">
				<Button small type="submit" disabled={!canSave}>{saving ? (scope === 'once' ? 'Saving…' : 'Saving · learning…') : 'Save note'}</Button>
				<Button small variant="ghost" type="button" onclick={onclose}>Cancel</Button>
				{#if error}<span class="err" role="alert">{error}</span>{/if}
			</div>
		</form>
	{:else}
		<div class="body">
			<p class="saved" id="{uid}-saved" tabindex="-1">
				<span class="said">{saved.comment ?? ''}</span>{#if saved.correction}<span class="instead">→ {saved.correction}</span>{/if}
			</p>
			{#if onapply || applied}
				<div class="actions">
					{#if applied}
						<span class="done" id="{uid}-applied" tabindex="-1"><Icon name="check" />Applied — the new version is open.</span>
					{:else}
						<Button small disabled={applying} onclick={apply}>{applying ? 'Revising…' : 'Apply to this draft'}</Button>
						<span class="hint">Makes the next version with just this change.</span>
					{/if}
				</div>
			{/if}
			{#if learned && onlearned}
				<span class="hint"><Icon name="sparkle" />Rule suggested below. Keep it, change the wording or dismiss it.</span>
			{:else if learned}
				<LearnedRule rule={learned} {clientId} {clientName} />
			{:else if ruleError}
				<span class="hint">Saved. No rule this time: {ruleError}</span>
			{/if}
			{#if error}<span class="err" role="alert">{error}</span>{/if}
		</div>
	{/if}
</div>

<style>
	.note-ed {
		display: grid;
		gap: 10px;
		max-width: 560px;
		padding: 10px 12px 12px;
		border: 1px solid var(--line);
		border-radius: 6px;
		background: var(--well);
	}
	.note-ed :global(textarea),
	.note-ed :global(input) {
		background: var(--bg);
	}
	.quote {
		margin: 0;
		padding: 6px 10px;
		border-left: 3px solid var(--line-strong);
		background: var(--bg);
		font-size: 12px;
		line-height: 1.5;
		color: var(--muted);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		max-height: 7.5em;
		overflow: auto;
	}
	.top {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: var(--muted);
		min-width: 0;
	}
	.top :global(svg) {
		width: 13px;
		height: 13px;
		flex: none;
	}
	.where {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.where strong {
		font-weight: 500;
		color: var(--ink);
	}
	.body {
		display: grid;
		gap: 10px;
	}
	.field {
		display: grid;
		gap: 4px;
	}
	.lbl {
		font-size: 12px;
		font-weight: 500;
		color: var(--muted);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.hint {
		font-size: 12px;
		color: var(--muted);
	}
	.hint :global(svg) {
		width: 12px;
		height: 12px;
		margin-right: 4px;
		vertical-align: -1px;
		color: var(--blue);
	}
	.actions {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	.saved {
		margin: 0;
		font-size: 13px;
	}
	.saved:focus,
	.done:focus {
		outline: none;
	}
	.saved:focus-visible,
	.done:focus-visible {
		border-radius: 4px;
		box-shadow: 0 0 0 3px var(--focus);
	}
	.instead {
		margin-left: 6px;
		color: var(--good);
		font-weight: 500;
	}
	.done {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 12px;
		color: var(--good);
	}
	.done :global(svg) {
		width: 13px;
		height: 13px;
	}
	.err {
		font-size: 12px;
		font-weight: 500;
		color: var(--bad);
	}
</style>
