<script>
	import { snapshot } from '$app/navigation';
	import { receive, send } from './crossfade.js';

	/** @type {Element} */
	let list;

	const saved = snapshot({ id: 'list', capture: () => list.scrollTop });
</script>

<div
	data-testid="list"
	style="height: 300px; overflow-y: auto"
	bind:this={list}
	{@attach (node) => void (node.scrollTop = saved.current ?? 0)}
>
	{#each { length: 60 }, key}
		<a href="/snapshot/value/crossfade/{key}" style="display: block; height: 60px">
			<span
				data-testid="row-{key}"
				style="display: block"
				in:receive|global={{ key }}
				out:send|global={{ key }}>{key}</span
			>
		</a>
	{/each}
</div>
