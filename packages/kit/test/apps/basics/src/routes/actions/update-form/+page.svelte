<script>
	import { applyAction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';

	/** @type {import('../enhance/$types').ActionData} */
	export let form;
	let count = 0;

	/** @param {'success' | 'failure'} type */
	function update(type) {
		applyAction({
			type,
			status: 200,
			data: { count: count++ },
			location: '/actions/enhance'
		});
	}
	function redirect() {
		applyAction({ type: 'redirect', status: 303, location: '/' });
	}
	function error() {
		applyAction({ type: 'error', error: { status: 400, message: 'Unexpected Form Error' } });
	}
</script>

<pre>{JSON.stringify(form)}</pre>
<output>{JSON.stringify(page.form)}</output>
<button class="increment-success" onclick={() => update('success')}>Increment (success)</button>
<button class="increment-invalid" onclick={() => update('failure')}>Increment (invalid)</button>
<button class="refreshAll" onclick={() => (window.promise = refreshAll())}>Refresh</button>
<button class="redirect" onclick={redirect}>Redirect</button>
<button class="error" onclick={error}>Error</button>
<a href="/actions/enhance">To enhance</a>
