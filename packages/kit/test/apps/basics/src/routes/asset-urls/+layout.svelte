<script>
	import { asset, resolve } from '$app/paths';

	let { children } = $props();
</script>

<a href={resolve('/asset-urls/[...path]', { path: 'deep/path' })}>navigate deeper</a>

<picture>
	<source media="(min-width: 800px)" srcset={asset('favicon.png') + '?wide'} />
	<img src={asset('favicon.png') + '?narrow'} alt="persistent" />
</picture>

{@render children()}

<img
	id="candidates"
	srcset={`${asset('favicon.png')}?small 500w, ${asset('favicon.png')}?large 1000w`}
	sizes="100vw"
	alt="width candidates"
/>

<div style="height: 6000px"></div>
<img id="lazy" loading="lazy" src={asset('favicon.png') + '?lazy'} alt="lazy" />

<video>
	<track id="captions" kind="captions" src={asset('captions.vtt')} srclang="en" label="English" />
</video>
