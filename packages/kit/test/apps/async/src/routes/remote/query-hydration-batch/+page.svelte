<script>
	import { browser } from '$app/env';
	import { get_first, get_thing } from './data.remote.js';

	const first = $derived(await get_first());
	const thing = $derived(await get_thing(first));

	let changed = $state(false);
	// Hold hydration open until the test releases it. A different batch
	// reads the same query when the state changes.
	const slow = browser
		? new Promise((resolve) => {
				window.addEventListener('release-hydration', () => resolve('client'), { once: true });
				window.addEventListener('change-state', () => (changed = true), { once: true });
				document.body.dataset.hydrating = 'true';
			})
		: 'server';
</script>

<p id="initial">{thing}, {await slow}</p>

{#if changed}
	<svelte:boundary>
		{#snippet pending()}<p>pending</p>{/snippet}
		<p id="changed">{await get_thing('first')}</p>
	</svelte:boundary>
{/if}
