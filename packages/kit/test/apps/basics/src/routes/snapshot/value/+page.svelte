<script>
	import { onMount } from 'svelte';
	import { afterNavigate, goto, snapshot } from '$app/navigation';
	import Child from './Child.svelte';
	import Late from './Late.svelte';

	/** @type {{ current: string | undefined }} */
	const saved = snapshot({ id: 'value', capture: () => text });
	let text = $derived(saved.current ?? '');

	let late = $state(false);

	/** Notes what each part of the page sees when it first looks. */
	/** @type {string[]} */
	const seen = [];
	if (typeof window !== 'undefined') Object.assign(window, { seen });

	/** @param {string} who */
	const look = (who) => seen.push(`${who}: ${text}`);

	look('script');
	onMount(() => void look('onMount'));
	afterNavigate(() => void look('afterNavigate'));

	/** @param {Element} _node */
	function transition(_node) {
		return () => {
			look('transition');
			return { duration: 0 };
		};
	}
</script>

<div>
	<input data-testid="text" bind:value={text} />
	<p in:transition|global>text</p>
	<Child {look} />

	<button onclick={() => void goto('', { shallow: true, state: { active: true } })}>shallow</button>
	<button onclick={() => (late = !late)}>late</button>
	{#if late}<Late />{/if}

	<a href="#hash">hash</a>
	<a href="/snapshot/value/other">other</a>
</div>
