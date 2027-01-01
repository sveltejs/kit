<script>
	import { do_something } from './data.remote.js';

	let status = $state(0);
	let message = $state('');
</script>

<button
	onclick={() =>
		do_something().catch((error) => {
			status = error.status;
			message = error.body.message;
		})}>Go</button
>
<p id="status">{status}</p>
<p id="message">{message}</p>
