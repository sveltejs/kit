<script>
	/** @type {import('./$types').PageData} */
	export let data;
</script>

<h1>a: {data.a}</h1>
<h2>b: {data.b}</h2>
<h3>empty: [{data.empty}], get: {data.get}</h3>
