<script>
	$effect(() => {
		new Worker(new URL('./old-worker.js', import.meta.url), { type: 'module' });
	});
</script>
