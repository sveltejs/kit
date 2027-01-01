<script>
	import { snapshot } from '$app/navigation';

	const saved = snapshot({ id: 'late', capture: () => 'saved' });
</script>

<p data-testid="late">{saved.current ?? 'none'}</p>
