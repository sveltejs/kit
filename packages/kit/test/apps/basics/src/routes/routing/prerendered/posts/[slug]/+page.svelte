<script lang="ts">
	import { page } from '$app/state';

	let { data }: import('./$types').PageProps = $props();
</script>

<h1>{data.slug}</h1>
<p>{page.route.id}</p>
