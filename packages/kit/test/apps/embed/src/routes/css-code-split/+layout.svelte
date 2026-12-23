<script>
	let { children } = $props();
</script>

<h1>layout</h1>
{@render children()}

<style>
	h1 {
		color: rgb(0, 0, 255);
	}
</style>
