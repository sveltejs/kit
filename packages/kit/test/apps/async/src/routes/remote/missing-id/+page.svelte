<script>
	import { get_value } from './data.remote.js';

	async function fail() {
		try {
			await get_value(true);
		} catch {
			// The test inspects the error response.
		}
	}
</script>

<p>{await get_value(false)}</p>
<button onclick={() => get_value(false).refresh()}>Refresh</button>
<button onclick={fail}>Fail</button>
