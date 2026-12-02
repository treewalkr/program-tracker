<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	/**
	 * A button that reads as a link: blue 12px text, no frame. For a quiet step
	 * inside a line of text or a row ("Go to week 3", "1 check to look at"),
	 * where a framed Button would shout. 40px tall on a touch screen.
	 */
	interface Props extends HTMLButtonAttributes {
		children?: Snippet;
	}

	let { children, class: cls, type = 'button', ...rest }: Props = $props();
</script>

<button {type} class={['lnk', cls]} {...rest}>{@render children?.()}</button>

<style>
	.lnk {
		appearance: none;
		border: 0;
		background: none;
		padding: 0;
		color: var(--blue);
		font: 500 12px var(--font-ui);
		text-align: left;
		cursor: pointer;
	}
	.lnk:hover {
		text-decoration: underline;
	}
	.lnk:disabled,
	.lnk[aria-disabled='true'] {
		color: var(--muted);
		cursor: default;
		text-decoration: none;
	}
	.lnk:focus-visible {
		outline: none;
		box-shadow: 0 0 0 3px var(--focus);
		border-radius: 4px;
	}
	@media (max-width: 720px), (pointer: coarse) {
		.lnk {
			min-height: 40px;
			display: inline-flex;
			align-items: center;
		}
	}
</style>
