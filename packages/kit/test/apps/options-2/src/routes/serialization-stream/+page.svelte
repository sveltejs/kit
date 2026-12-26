<script>
	export let data;
</script>

<p>{data.immediate.bar()}</p>

<h1>
	{#await data.foo}
		Loading...
	{:then result}
		{result.bar()}
	{/await}
</h1>
