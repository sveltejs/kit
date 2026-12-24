<script>
	import { notify_version } from '../client.svelte.js';

	async function load() {
		await Promise.resolve();
		notify_version('<new-deployment>');
		return 'ok';
	}

	const value = $derived(await load());
</script>

{value}
