<script>
	import { batch_redirect } from './data.remote.js';

	let status = $state('idle');

	/** @param {string} source */
	async function run(source) {
		status = 'pending';

		try {
			// the redirect must settle every query in the batch, not just the one that caused it
			await Promise.all([batch_redirect(source), batch_redirect('sibling')]);
			status = 'resolved';
		} catch {
			status = 'rejected';
		}
	}
</script>

<button id="handler" onclick={() => run('handler')}>handler</button>
<button id="resolver" onclick={() => run('resolver')}>resolver</button>
<p id="status">{status}</p>
