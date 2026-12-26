<script lang="ts">
	import { page } from '$app/state';
	import { get_name, rename, touch } from './data.remote';

	let show = $state(true);
	const id = $derived(page.url.searchParams.get('id')!);

	function keep<T>(proxy: T) {
		// Keep the proxy reachable after hiding the query until the test releases it.
		if (typeof window !== 'undefined') (window as any).kept_query = proxy;
		return proxy;
	}
</script>

<button onclick={() => (show = !show)}>{show ? 'Hide' : 'Show'}</button>

<svelte:boundary>
	{#if show}
		<p id="name">{await keep(get_name(id))}</p>
	{/if}
	{#snippet pending()}Loading...{/snippet}
</svelte:boundary>

<form {...touch}>
	<button>Touch</button>
</form>
{#if touch.result?.touched}<p>Touched</p>{/if}

<form {...rename}>
	<input {...rename.fields.id.as('hidden', id)} />
	<button>Rename</button>
</form>
{#if rename.result?.renamed}<p>Renamed</p>{/if}
