<script>
	import { goto } from '$app/navigation';
	import { asset, resolve } from '$app/paths';

	let { children } = $props();
</script>

<picture>
	<source media="(min-width: 800px)" srcset={asset('favicon.png?wide')} />
	<img src={asset('favicon.png?narrow')} alt="" />
</picture>

<img
	class="srcset-img"
	srcset="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7 1x, {asset(
		'favicon.png?2x'
	)} 2x"
	alt=""
/>

<a href={resolve('/stale-asset-url/a/b')}>go to a/b</a>
<button onclick={() => goto(resolve('/stale-asset-url/a/b'), { shallow: true })}>
	shallow to a/b
</button>

{@render children()}
