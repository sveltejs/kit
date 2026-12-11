<script>
	import { onMount } from 'svelte';
	import MyWorker from '#lib/worker.js?worker';

	onMount(() => {
		new MyWorker();
	});
</script>
