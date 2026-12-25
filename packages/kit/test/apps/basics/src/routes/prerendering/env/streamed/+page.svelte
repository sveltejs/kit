<script>
	let { data } = $props();
</script>

<h2>
	{#await data.foo}
		loading
	{:then foo}
		{foo.bar()}
	{/await}
</h2>
