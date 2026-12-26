<script lang="ts">
	import { pick } from './form.remote.ts';

	const options = ['a', 'b'];

	let group = $state<string[]>([]);
	let captured = $state<unknown>();

	pick.enhance(async ({ fields, submit }) => {
		captured = fields.ids.value();
		await submit();
	});
</script>

<form {...pick}>
	<!-- these change the boxes through the binding, which fires no `input` event -->
	<button type="button" id="all" onclick={() => (group = [...options])}>all</button>
	<button type="button" id="none" onclick={() => (group = [])}>none</button>

	{#each options as option (option)}
		<input {...pick.fields.ids.as('checkbox', option)} bind:group />
	{/each}

	<button id="submit">submit</button>
</form>

<p id="captured">{JSON.stringify(captured)}</p>
<p id="result">{JSON.stringify(pick.result)}</p>
