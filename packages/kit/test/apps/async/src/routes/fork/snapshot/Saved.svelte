<script>
	import { onMount } from 'svelte';
	import { snapshot } from '$app/navigation';

	/** @type {{ current: string | undefined }} */
	const saved = snapshot({ id: 'fork', capture: () => text });
	let text = $derived(saved.current ?? '');

	/** @type {string[]} */
	// svelte-ignore state_referenced_locally
	let seen = $state([`script: ${text}`]);
	onMount(() => void seen.push(`onMount: ${text}`));
</script>

<input bind:value={text} />
<p id="seen">{seen.join(', ')}</p>
