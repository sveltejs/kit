<script>
	import { MESSAGE } from '$app/env/public';

	let { data } = $props();
</script>

<p>{MESSAGE}</p>

<h1>
	{#await data.foo}
		Loading...
	{:then result}
		{result.bar()}
	{/await}
</h1>
