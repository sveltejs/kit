<script>
	import { browser } from '$app/env';

	let { data } = $props();
</script>

<h2 data-testid="b">b ({browser ? 'browser' : 'server'})</h2>

<p data-testid="streamed-b">{#await data.streamed}loading{:then text}{text}{/await}</p>
