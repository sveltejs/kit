<script>
	import { pushState } from '$app/navigation';
	import Awaited from '../Awaited.svelte';
</script>

<h1>three</h1>
<Awaited name="three" />
<button onclick={() => pushState('', {})}>shallow</button>
<a href="/fork/snapshot/four">four</a>
