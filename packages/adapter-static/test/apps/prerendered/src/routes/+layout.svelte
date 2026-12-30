<script>
	/** @type {import('./$types').LayoutData} */
	export let data;
</script>

<nav>{data.server}, {data.fetched}</nav>

<slot />
