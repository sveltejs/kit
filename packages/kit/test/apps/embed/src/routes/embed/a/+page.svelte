<script>
	import { browser } from '$app/env';

	let { data } = $props();
</script>

<h2 data-testid="a">a ({browser ? 'browser' : 'server'})</h2>

<p data-testid="streamed-a">{#await data.streamed}loading{:then text}{text}{/await}</p>
