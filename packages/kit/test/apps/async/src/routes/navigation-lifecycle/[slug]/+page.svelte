<script>
	import { page } from '$app/state';
	import Child from './child.svelte';

	const slug = $derived(page.shallow?.params?.slug ?? page.params.slug);
</script>

{#key slug}
	<Child {slug} />
{/key}
