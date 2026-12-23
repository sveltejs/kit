<script>
	import { batch_redirect } from './data.remote.js';

	let status = $state('idle');

	/** @param {string} source */
	async function run(source) {
		status = 'pending';

		try {
			await batch_redirect(source);
			status = 'resolved';
		} catch {
			status = 'rejected';
		}
	}
</script>

<button id="handler" onclick={() => run('handler')}>handler</button>
<button id="resolver" onclick={() => run('resolver')}>resolver</button>
<p id="status">{status}</p>
