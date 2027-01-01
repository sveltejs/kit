<script>
	import { page } from '$app/state';
	import { receive, send } from '../crossfade.js';

	const key = Number(page.params.id);
</script>

<div style="padding-top: 100px">
	<h1 data-testid="item" in:receive|global={{ key }} out:send|global={{ key }}>{key}</h1>
</div>
