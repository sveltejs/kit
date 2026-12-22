<script>
	export let data;
	export let form;
</script>

<p>{data.immediate.bar()}</p>

<h1>
	{#await data.foo}
		Loading...
	{:then result}
		{result.bar()}
	{/await}
</h1>

<form method="POST">
	<button>Submit</button>
</form>

{#if form}
	<h2>{form.foo.bar()}</h2>
{/if}
