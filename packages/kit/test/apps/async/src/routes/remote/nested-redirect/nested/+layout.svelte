<script>
	import { logout, logout_absolute, logout_root_relative, me } from '../auth.remote.ts';

	let { children } = $props();

	const user = $derived(await me());
</script>

{#if user}
	<form {...logout}>
		<button type="submit">Logout</button>
	</form>
	<form {...logout_root_relative}>
		<button type="submit">Logout root-relative</button>
	</form>
	<form {...logout_absolute}>
		<button type="submit">Logout absolute</button>
	</form>
{/if}

{@render children()}
