<script lang="ts">
	import { formatFigure, parseFigure, stepFigure } from './input/figure';
	import { selectOnTap } from './input/entry';

	/**
	 * Input 04 · Framed cell — text or a figure edited inside a dense table,
	 * week row or session header. Always framed (white fill, hairline border,
	 * 28px; 40px with 16px type on touch), so the value reads as editable
	 * before any hover; a read-only or disabled cell drops the frame.
	 * Enter commits, Esc reverts; `oncommit` fires only when the value changed.
	 * A figure cell with `step` steps on ↑/↓ like a number field. Tapping any
	 * figure cell selects its figure, so typing replaces it.
	 */
	interface Props {
		/** Accessible name: "Notes for Back squat". */
		label: string;
		value?: string;
		placeholder?: string;
		/** Mono, tabular, centred, in a 46px cell (56px on touch). */
		figure?: boolean;
		/** Width in `ch` of the cell's own type; omit for the default (46px figure, or fill the column for text). */
		width?: number;
		disabled?: boolean;
		/** Shown, not editable: the frame drops away. */
		readonly?: boolean;
		maxlength?: number;
		/** Marks the cell as holding a value that can't be saved; the message sits outside the cell. */
		invalid?: boolean;
		/** With `figure`: ↑/↓ step the figure by this (Shift ×10), clamped to min/max. */
		step?: number;
		min?: number;
		max?: number;
		/** With `figure`: the value can be negative, so phones get a keyboard with a minus key (iOS's decimal pad has none). */
		signed?: boolean;
		/** With `figure`: a whole number (bpm, reps), so phones get the digits-only keypad. */
		numeric?: boolean;
		oncommit?: (value: string) => void;
	}

	let { label, value = $bindable(''), placeholder, figure = false, width, disabled = false, readonly = false, maxlength, invalid = false, step, min, max, signed = false, numeric = false, oncommit }: Props = $props();

	let start = '';
	let el = $state<HTMLInputElement>();

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Enter') {
			e.preventDefault();
			el?.blur();
		} else if (e.key === 'Escape') {
			e.preventDefault();
			value = start;
			el?.blur();
		} else if (figure && step && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
			e.preventDefault();
			value = formatFigure(stepFigure(parseFigure(value), step * (e.shiftKey ? 10 : 1), e.key === 'ArrowUp' ? 1 : -1, min, max));
		}
	}

	function onblur() {
		if (value !== start) oncommit?.(value);
	}
</script>

<input
	bind:this={el}
	class="cell"
	class:fig={figure}
	type="text"
	inputmode={figure && !signed ? (numeric ? 'numeric' : 'decimal') : undefined}
	pattern={figure && numeric && !signed ? '[0-9]*' : undefined}
	aria-label={label}
	{placeholder}
	{disabled}
	{readonly}
	{maxlength}
	aria-invalid={invalid || undefined}
	autocomplete="off"
	enterkeyhint="done"
	style:width={width ? `calc(${width}ch + ${figure ? 6 : 18}px)` : undefined}
	bind:value
	onfocus={() => (start = value)}
	{onblur}
	{onkeydown}
	{@attach figure && selectOnTap}
/>

<style>
	/* DESIGN.md › In-row cells: framed at rest, never waiting for hover. */
	.cell {
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
		height: var(--field-h, 28px);
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: 4px;
		background: var(--bg);
		color: var(--ink);
		font: 400 var(--field-font, 13px) var(--font-ui);
		caret-color: var(--blue);
	}
	.cell::placeholder { color: var(--muted); }
	.fig {
		width: 46px;
		/* five figures ("10–12", "102.5") fit at 12px and at touch's 16px in 56px */
		padding: 0 2px;
		font: 500 var(--field-font, 12px) var(--font-mono);
		font-variant-numeric: tabular-nums;
		text-align: center;
	}
	.cell:hover:not(:disabled):not(:read-only):not(:focus):not([aria-invalid='true']) { border-color: var(--line-strong); }
	.cell:focus { outline: none; border-color: var(--blue); box-shadow: 0 0 0 3px var(--focus-ring); }
	.cell[aria-invalid='true'] { border-color: var(--bad); }
	/* read-only or disabled: just the value, no frame */
	.cell:disabled, .cell:read-only { border-color: transparent; background: none; box-shadow: none; }
	.cell:disabled { color: var(--muted); cursor: not-allowed; }
	/* touch type (the same switch as --field-h / --field-font): a finger-size figure cell */
	@media (max-width: 720px), (pointer: coarse) { .fig { width: 56px; } }
</style>
