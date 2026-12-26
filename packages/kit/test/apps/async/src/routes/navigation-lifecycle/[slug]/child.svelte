<script>
	import { pause } from '../control.js';

	let { slug } = $props();
	// The parent recreates this component whenever slug changes.
	// svelte-ignore state_referenced_locally
	if (slug === 'b') await pause('render');
	$effect(() => console.log(`${slug} mounted`));
</script>

<h1>{slug}</h1>
