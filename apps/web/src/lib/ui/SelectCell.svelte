<script lang="ts" generics="T extends string">
	import Dropdown from './select/Dropdown.svelte';
	import OptionList from './select/OptionList.svelte';
	import Icon from './Icon.svelte';
	import { Listbox } from './select/listbox.svelte';
	import type { SelectOption } from './select/options';

	/**
	 * Select 04 · Framed cell — a picker inside a dense table, week row or
	 * session header. Always framed (white fill, hairline border, 28px; 40px
	 * with 16px type on touch) with its chevron showing, so it reads as a
	 * choice before any hover. Disabled drops the frame and the chevron.
	 */
	interface Props {
		options: SelectOption<T>[];
		value?: T | undefined;
		onchange?: (value: T) => void;
		/** Accessible name: "Role for Back squat". */
		label: string;
		disabled?: boolean;
		open?: boolean;
	}

	let { options, value = $bindable(), onchange, label, disabled = false, open = $bindable(false) }: Props = $props();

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

<Dropdown bind:open inline panelWidth="200px">
	{#snippet trigger()}
		<button
			type="button"
			class="sel"
			role="combobox"
			aria-haspopup="listbox"
			aria-expanded={open}
			aria-controls="{uid}-list"
			aria-label="{label}: {chosen?.label ?? ''}"
			aria-activedescendant={open ? `${uid}-list-${lb.active}` : undefined}
			{disabled}
			onclick={lb.toggle}
			onkeydown={lb.onkeydown}
		>
			<span class="t">{chosen?.label ?? ''}</span><Icon name="chevron" />
		</button>
	{/snippet}
	<OptionList id="{uid}-list" {label} {options} selected={value === undefined ? [] : [value]} active={lb.active} onpick={pick} onhover={(i) => (lb.active = i)} />
</Dropdown>

<style>
	/* DESIGN.md › In-row cells: framed at rest, chevron always visible. */
	.sel {
		box-sizing: border-box;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		max-width: 100%;
		height: var(--field-h, 28px);
		padding: 0 6px 0 8px;
		border: 1px solid var(--line);
		border-radius: 4px;
		background: var(--bg);
		color: var(--ink);
		font: 400 var(--field-font, 13px) var(--font-ui);
		white-space: nowrap;
		cursor: pointer;
	}
	.t { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
	.sel :global(svg) { flex: none; width: 14px; height: 14px; color: var(--muted); }
	.sel:hover:not(:disabled) { border-color: var(--line-strong); }
	.sel[aria-expanded='true'] { border-color: var(--blue); }
	.sel:focus-visible { border-color: var(--blue); outline: none; box-shadow: 0 0 0 3px var(--focus-ring); }
	/* disabled: just the value, no frame */
	.sel:disabled { border-color: transparent; background: none; cursor: default; }
	.sel:disabled :global(svg) { visibility: hidden; }
</style>
