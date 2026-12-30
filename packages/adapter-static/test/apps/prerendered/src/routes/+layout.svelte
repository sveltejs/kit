<script>
	/** @type {import('./$types').LayoutData} */
	export let data;
</script>

<nav>{data.read}, {data.fetched}, {data.answer_from_api}, {data.missing}</nav>
<footer>{data.route_id}</footer>

<slot />
