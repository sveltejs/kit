<script lang="ts">
	import { save } from './form.remote.ts';

	let disabled = $state(false);

	// submits without resetting the form
	save.enhance(async ({ submit }) => {
		await submit();
	});
</script>

<form {...save}>
	<input {...save.fields.note.as('text')} {disabled} />
	<button type="button" id="disable" onclick={() => (disabled = true)}>disable</button>
	<button id="submit">submit</button>
</form>

<p id="result">{save.result}</p>
