<script>
	import { snapshot } from '$app/navigation';

	let message = $state('');
	let restores = $state(0);

	snapshot({
		id: 'message',
		early: true,
		capture: () => message,
		restore: (value) => {
			message = value;
			restores += 1;
		}
	});
</script>

<input bind:value={message} />
<p data-testid="restores">{restores}</p>
