<script>
	import { getContext } from 'svelte';
	import { snapshot } from '$app/navigation';

	/** @type {() => string} */
	const layout = getContext('snapshot-early-layout');

	let value = $state('');
	let seen = $state('');

	snapshot({
		id: 'snapshot-early-page',
		early: true,
		capture: () => value,
		restore: (v) => (value = v)
	});

	/**
	 * A deferred transition, as one that measures the page would be: it records what it sees.
	 * @param {Element} _node
	 */
	function measure(_node) {
		return () => {
			seen = `${layout()} / ${value}`;
			return { duration: 0 };
		};
	}
</script>

<input data-testid="page" bind:value />
<p data-testid="seen" in:measure|global>{seen}</p>

<a href="/snapshot/early/b">b</a>
