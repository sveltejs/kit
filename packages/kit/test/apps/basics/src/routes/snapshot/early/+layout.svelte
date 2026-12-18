<script>
	import { setContext } from 'svelte';
	import { snapshot } from '$app/navigation';

	let { children } = $props();

	let value = $state('');

	snapshot({
		id: 'snapshot-early-layout',
		early: true,
		capture: () => value,
		restore: (v) => (value = v)
	});

	setContext('snapshot-early-layout', () => value);
</script>

<input data-testid="layout" bind:value />

{@render children()}
