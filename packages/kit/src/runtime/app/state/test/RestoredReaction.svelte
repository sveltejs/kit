<script>
	import { notify_version } from '../client.svelte.js';

	const value = $derived((await Promise.resolve(), notify_version('<new-deployment>'), 'ok'));
</script>

{value}
