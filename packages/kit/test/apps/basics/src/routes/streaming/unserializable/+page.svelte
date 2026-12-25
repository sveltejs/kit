<script>
	let { data } = $props();
</script>

<p class="invalid">
	{#await data.invalid}loading{:then}success{:catch}fail{/await}
</p>
<p class="later">
	{#await data.later}loading{:then later}{later}{/await}
</p>
