<script>
	import { onMount } from 'svelte';

	let { look } = $props();

	// svelte-ignore state_referenced_locally
	look('child script');
	onMount(() => void look('child onMount'));
</script>
