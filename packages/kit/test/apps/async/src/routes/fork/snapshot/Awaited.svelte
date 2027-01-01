<script>
	import { onMount } from 'svelte';
	import { snapshot } from '$app/navigation';

	/** @type {{ name: string }} */
	let { name } = $props();

	await Promise.resolve();

	/** @type {{ current: string | undefined }} */
	const saved = snapshot({ id: 'fork-awaited', capture: () => text });
	let text = $derived(saved.current ?? '');

	/** @type {string[]} */
	// svelte-ignore state_referenced_locally
	let seen = $state([`script: ${text}`]);
	onMount(() => void seen.push(`onMount: ${text}`));

	// lets the test wait until a preloaded page has got this far
	if (typeof window !== 'undefined') {
		const global = /** @type {any} */ (window);
		// svelte-ignore state_referenced_locally
		(global.prepared ??= []).push(name);
	}
</script>

<input bind:value={text} />
<p id="seen">{seen.join(', ')}</p>
