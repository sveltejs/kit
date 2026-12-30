<script>
	let { data } = $props();
</script>

{#await data.late then value}
	<p>{value}</p>
{/await}
