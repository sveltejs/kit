<script>
	let { data, form } = $props();
</script>

<h1>{data.foo.bar()}</h1>

<form method="POST">
	<button>submit</button>
</form>

{#if form}
	<h2>{form.foo.bar()}</h2>
{/if}
