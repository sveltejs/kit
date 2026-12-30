<script>
	import { page } from '$app/state';

	let count = $state(0);
</script>

<h1>{page.status}: {page.error?.message}</h1>
<code>{page.url.pathname}</code>
<button onclick={() => count++}>{count}</button>
