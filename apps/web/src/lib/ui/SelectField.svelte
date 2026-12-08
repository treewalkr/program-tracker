<script lang="ts" generics="T extends string">
	import Dropdown from './select/Dropdown.svelte';
	import OptionList from './select/OptionList.svelte';
	import Icon from './Icon.svelte';
	import { Listbox } from './select/listbox.svelte';
	import type { SelectOption } from './select/options';

	/**
	 * Select 01 · Primer field — the form default. Reads as a text input with a
	 * chevron so a form column stays one shape. Also the base for the Described
	 * (07) and Grouped (08) styles.
	 */
	interface Props {
		options: SelectOption<T>[];
		value?: T | undefined;
		onchange?: (value: T) => void;
		/** Visible label above the field; also the accessible name. */
		label: string;
		placeholder?: string;
		disabled?: boolean;
		invalid?: boolean;
		/** Id(s) of the hint or error line under the field, for `aria-describedby`. */
		describedby?: string;
		/** Controlled open state (stories, tests). */
		open?: boolean;
		/** Widest the field grows; `none` fills a form-grid column. */
		maxWidth?: string;
		/** Keep the label for screen readers only (an inline add or edit row). */
		hideLabel?: boolean;
		/**
		 * One line at the control height: the closed field shows only the chosen
		 * option's label (truncated); descriptions stay in the open list. For a
		 * picker in a list row.
		 */
		compact?: boolean;
	}

	let { options, value = $bindable(), onchange, label, placeholder = 'Choose…', disabled = false, invalid = false, describedby, open = $bindable(false), maxWidth = '300px', hideLabel = false, compact = false }: Props = $props();

	const uid = $props.id();
	const chosen = $derived(options.find((o) => o.value === value));

	const lb = new Listbox<T>({
		items: () => options,
		selectedIndex: () => options.findIndex((o) => o.value === value),
		isOpen: () => open,
		setOpen: (v) => (open = v),
		pick,
	});

	function pick(o: SelectOption<T>) {
		value = o.value;
		onchange?.(o.value);
		open = false;
	}
</script>

<div class="field">
	<span class="lbl" class:sr-only={hideLabel} id="{uid}-l">{label}</span>
	<Dropdown bind:open {maxWidth}>
		{#snippet trigger()}
			<button
				type="button"
				class="sel"
				class:err={invalid}
				class:compact
				role="combobox"
				aria-haspopup="listbox"
				aria-expanded={open}
				aria-controls="{uid}-list"
				aria-labelledby="{uid}-l"
				aria-invalid={invalid || undefined}
				aria-describedby={describedby}
				aria-activedescendant={open ? `${uid}-list-${lb.active}` : undefined}
				{disabled}
				onclick={lb.toggle}
				onkeydown={lb.onkeydown}
			>
				{#if chosen}
					<span class="val">
						{#if chosen.avatar}<span class="av" aria-hidden="true">{chosen.avatar}</span>{/if}
						<span class="t">
							<span>{chosen.label}</span>
							{#if chosen.description && !compact}<span class="d">{chosen.description}</span>{/if}
						</span>
					</span>
				{:else}
					<span class="ph">{placeholder}</span>
				{/if}
				<Icon name="chevrons-up-down" />
			</button>
		{/snippet}
		<OptionList id="{uid}-list" {label} {options} selected={value === undefined ? [] : [value]} active={lb.active} onpick={pick} onhover={(i) => (lb.active = i)} />
	</Dropdown>
</div>

<style>
	.field { display: grid; gap: 4px; }
	.lbl { font: 500 12px var(--font-ui); color: var(--ink); }
	.sel {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		width: 100%;
		min-height: var(--field-h, 32px);
		padding: 5px 12px;
		background: var(--well);
		border: 1px solid var(--line);
		border-radius: var(--radius);
		font: 400 var(--field-font, 14px) var(--font-ui);
		color: var(--ink);
		cursor: pointer;
		text-align: left;
	}
	.sel:hover:not(:disabled) { background: var(--well-2); }
	.sel:focus-visible, .sel[aria-expanded='true'] {
		background: var(--surface);
		border-color: var(--blue);
		box-shadow: 0 0 0 3px var(--focus-ring);
		outline: none;
	}
	.sel.err { border-color: var(--bad); }
	.sel:disabled { opacity: 0.55; cursor: not-allowed; }
	.sel :global(svg) { width: 14px; height: 14px; flex: none; color: var(--muted); }
	.val { display: flex; align-items: center; gap: 8px; min-width: 0; }
	.t { display: flex; flex-direction: column; line-height: 1.3; min-width: 0; }
	.d { font-size: 12px; color: var(--muted); }
	/* compact: exactly the control height, one truncated line */
	.sel.compact { height: var(--field-h, 32px); padding-block: 0; }
	.sel.compact .val { flex: 1; }
	.sel.compact .t { flex: 1; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.ph { color: var(--muted); }
	.av {
		width: 20px; height: 20px; flex: none; border-radius: 99px;
		background: var(--avatar-bg); color: var(--ink);
		font: 600 10px/20px var(--font-ui); text-align: center;
	}
</style>
