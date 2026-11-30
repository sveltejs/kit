<script>
	import { browser } from '$app/env';
	import { pair } from './coordination.js';

	/** @type {import('./$types').PageData} */
	export let data;

	if (!browser) {
		// Resume the other request's load in a microtask while this render is still active.
		if (data.mode === 'render') pair(data.id).rendering.resolve(undefined);
		if (data.mode === 'eager') {
			void fetch('data:text/plain,one');
			void fetch('data:text/plain,two');
		}
		if (data.mode === 'relative') void fetch('/relative');
	}
</script>

<p>{data.text}</p>
