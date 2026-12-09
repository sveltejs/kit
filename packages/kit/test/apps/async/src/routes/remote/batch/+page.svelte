<script lang="ts">
	import {
		get_todo,
		set_todo_title_server_refresh,
		reset_todos,
		set_todo_title,
		append_to_all_titles_requested
	} from './batch.remote.js';

	let refreshes = $state(0);

	const todoIds = ['1', '2', '1', 'error'];
	// Need to write this outside at the top level to ensure tests succeed in non-async-mode
	// Else updates are not coming through properly because of state-created-inside-effects-not-updating logic in non-async mode
	const todos = todoIds.map((id) => ({ id, promise: get_todo(id) }));
</script>

<h1>Query Batch Test</h1>

<ul>
	{#each todos as { id, promise }, idx (idx)}
		<li>
			<svelte:boundary>
				<span id="batch-result-{idx + 1}">{(await promise)?.title}</span>

				{#snippet failed(error: unknown)}
					<span id="batch-result-{idx + 1}"
						>Error loading todo {id}: {(error as App.Error).message}</span
					>
				{/snippet}
			</svelte:boundary>
		</li>
	{/each}
</ul>

<button onclick={() => todoIds.forEach((id) => get_todo(id).refresh())}>refresh</button>
<button
	onclick={async () => {
		await set_todo_title({ id: '1', title: 'Buy cat food' });
	}}
	id="batch-set-btn"
>
	set first todo
</button>
<button
	onclick={async () => {
		await set_todo_title_server_refresh({ id: '2', title: 'Walk the dog (refreshed)' });
	}}
	id="batch-refresh-btn"
>
	refresh second todo via command
</button>
<button
	onclick={async () => {
		await reset_todos();
	}}
	id="batch-reset-btn"
>
	reset todos
</button>
<button
	onclick={async () => {
		await append_to_all_titles_requested(' (requested)').updates(get_todo);
	}}
	id="batch-requested-refresh-all-btn"
>
	refresh all via requested
</button>

<button
	onclick={() => {
		const todo = get_todo('1');
		void todo.refresh().then(() => refreshes++);
		void todo.refresh().then(() => refreshes++);
	}}
	id="batch-refresh-twice-btn"
>
	refresh first todo twice
</button>
<p id="batch-refreshes">{refreshes}</p>
