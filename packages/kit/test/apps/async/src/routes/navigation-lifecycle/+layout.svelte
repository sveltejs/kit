<script>
	import { afterNavigate, onNavigate } from '$app/navigation';
	import { navigating } from '$app/state';
	import { block, resume } from './control.js';

	let { children } = $props();

	onNavigate(({ to, type, complete }) => {
		const target = `${type} -> ${to?.url.pathname.split('/').pop()}`;
		console.log(`onNavigate ${target}`);
		complete.then(
			() => console.log(`complete ${target}`),
			() => console.log(`aborted ${target}`)
		);
		return () => console.log(`cleanup ${target}`);
	});
	afterNavigate(({ to, type }) => {
		console.log(`afterNavigate ${type} -> ${to?.url.pathname.split('/').pop()}`);
	});
</script>

<nav data-sveltekit-preload-data="false">
	<a href="/navigation-lifecycle/a">a</a>
	<a href="/navigation-lifecycle/b">b</a>
</nav>
<button onclick={block}>Block load</button>
<button onclick={() => resume('load')}>Resume load</button>
<button onclick={() => resume('render')}>Resume render</button>
<p id="navigating">{navigating.to?.url.pathname ?? 'idle'}</p>
{@render children()}
