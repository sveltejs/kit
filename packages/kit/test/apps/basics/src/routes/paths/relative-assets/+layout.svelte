<script>
	import { asset } from '$app/paths';

	let { children } = $props();
</script>

<picture>
	<source media="(min-width: 800px)" srcset={asset('favicon.png')} />
	<img data-testid="layout-picture-img" src={asset('test.ico')} alt="" />
</picture>

<img data-testid="layout-eager-img" src="{asset('favicon.png')}?eager" alt="" />

{@render children()}

<div style="margin-top: 3000px">
	<img data-testid="layout-lazy-img" loading="lazy" src="{asset('favicon.png')}?lazy" alt="" />
</div>
