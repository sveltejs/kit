<script>
	let broken = $state(false);

	const message = $derived.by(() => {
		if (broken) throw new Error('render error');
		return 'working';
	});
</script>

<p>{message}</p>
<button onclick={() => (broken = true)}>break</button>
