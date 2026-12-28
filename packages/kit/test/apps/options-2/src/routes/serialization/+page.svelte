<script>
	import { get_foo } from './foo.remote.js';

	let { data, form } = $props();
</script>

<h1>{data.foo.bar()}</h1>
<p>{(await get_foo()).bar()}</p>

<form method="POST">
	<button>submit</button>
</form>

{#if form}
	<h2>{form.foo.bar()}</h2>
{/if}
