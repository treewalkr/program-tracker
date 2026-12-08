<script lang="ts" generics="T extends string">
	import SelectField from './SelectField.svelte';
	import type { SelectOption } from './select/options';

	/**
	 * Select 07 · Described options — two lines per option: name, then what it
	 * does. For choices where the label alone invites a wrong pick. Give every
	 * option a `description`. `compact` (in a list row) keeps the closed field
	 * to the chosen name on one line; the descriptions show when it opens.
	 */
	interface Props {
		options: SelectOption<T>[];
		value?: T | undefined;
		onchange?: (value: T) => void;
		label: string;
		placeholder?: string;
		disabled?: boolean;
		invalid?: boolean;
		open?: boolean;
		/** Keep the label for screen readers only (a picker in a list row). */
		hideLabel?: boolean;
		/** A picker in a list row: the closed field is one line at the control height, descriptions only in the open list. */
		compact?: boolean;
		maxWidth?: string;
	}

	let { value = $bindable(), open = $bindable(false), ...rest }: Props = $props();
</script>

<SelectField {...rest} bind:value bind:open />
