<script>
	let { data } = $props();
</script>

<p>styled</p>
<a href={data.url}>Download stylesheet</a>

<style>
	p {
		background-image: url('./image.svg?no-inline');
		color: rgb(255, 0, 0);
	}
</style>
