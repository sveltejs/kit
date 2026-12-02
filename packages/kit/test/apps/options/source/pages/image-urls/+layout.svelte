<script>
	import { asset } from '$app/paths';
</script>

<picture>
	<source media="(min-width: 800px)" srcset={asset('favicon.png') + '?wide'} />
	<img src={asset('favicon.png') + '?narrow'} alt="persistent" />
</picture>

<slot />
