<script>
	import { prerendered } from '$app/manifest';
</script>

{#each prerendered as { path }}
	<p>{path}</p>
{/each}
