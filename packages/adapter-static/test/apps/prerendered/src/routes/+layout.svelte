<script>
	/** @type {import('./$types').LayoutData} */
	export let data;
</script>

<nav>{data.read}, {data.fetched}, {data.answer_from_api}</nav>

<slot />
