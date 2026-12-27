<script>
	import { logout, me } from '../auth.remote.js';

	let { children } = $props();

	const user = $derived(await me());
</script>

{#if user}
	<form {...logout}>
		<button>Logout</button>
	</form>
{/if}

{@render children()}
