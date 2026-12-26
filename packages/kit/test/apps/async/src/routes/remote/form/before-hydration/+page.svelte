<script lang="ts">
	import { draft, get_keys, rename, save } from './form.remote.ts';

	draft.fields.set({ title: 'a title', content: 'some content' });
</script>

<form {...save}>
	<input id="name" {...save.fields.name.as('text')} />
	<input id="late" {...save.fields.late.as('text')} />
	<input id="news" {...save.fields.news.as('checkbox', true)} />
	<input {...save.fields.tags.as('checkbox', 'a')} />
	<input {...save.fields.tags.as('checkbox', 'b')} />
	<select id="size" {...save.fields.size.as('select')}>
		<option value="s">s</option>
		<option value="m">m</option>
	</select>
	<select {...save.fields.kind.as('select')}>
		<option value="x">x</option>
	</select>
	<input {...save.fields.volume.as('range')} />
	<input id="count" {...save.fields.count.as('number', 5)} />
	<input {...save.fields.plan.as('radio', 'x', true)} />
	<input {...save.fields.plan.as('radio', 'y')} />
</form>

{#each await get_keys() as key (key)}
	{@const keyed = rename.for(key)}
	<form {...keyed}>
		<input id="title-{key}" {...keyed.fields.title.as('text')} />
	</form>
{/each}

<form {...draft}>
	<input id="draft-title" {...draft.fields.title.as('text')} />
	<input id="draft-content" {...draft.fields.content.as('text')} />
</form>

<p id="draft">
	{JSON.stringify(draft.fields.value())}
	{draft.fields.title.dirty()}
	{draft.fields.content.dirty()}
</p>

<p id="value">{JSON.stringify(save.fields.value())}</p>
