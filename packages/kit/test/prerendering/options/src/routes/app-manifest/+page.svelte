<script>
	import { assets } from '$app/manifest';
</script>

{#each assets as { path }}
	<p>{path}</p>
{/each}
