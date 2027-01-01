<script>
	import { snapshot } from '$app/navigation';

	let { children } = $props();

	let count = $state(0);

	/** @type {{ current: number | undefined }} */
	const kept = snapshot({ id: 'kept', capture: () => count });
	/** @type {{ current: number | undefined }} */
	const fresh = snapshot({ id: 'fresh', reset: true, capture: () => count });
</script>

<button onclick={() => (count += 1)}>count</button>
<p data-testid="kept">{kept.current ?? 'none'}</p>
<p data-testid="fresh">{fresh.current ?? 'none'}</p>

<div class="pages">{@render children()}</div>

<style>
	.pages {
		display: grid;
	}

	.pages > :global(*) {
		grid-area: 1 / 1;
	}
</style>
