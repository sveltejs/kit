<script>
	import { onNavigate } from '$app/navigation';

	const { children } = $props();
	let pending = $state(false);
	let finish = $state(() => {});

	onNavigate(
		() =>
			new Promise((resolve) => {
				pending = true;
				finish = () => {
					pending = false;
					resolve();
				};
			})
	);
</script>

<div data-sveltekit-preload-data="hover">
	<a href="/navigation-lifecycle/on-navigate-preload/b">b</a>
	<a href="/navigation-lifecycle/on-navigate-preload/c">c</a>
</div>
{#if pending}
	<button onclick={finish}>Finish navigation</button>
{/if}
{@render children()}
