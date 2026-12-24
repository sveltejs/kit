<script>
	import { echo, upload } from './data.remote.js';

	let result = $state('');
</script>

<button
	id="file"
	onclick={async () => {
		const file = new File(['hello\nworld'], 'é "q".txt', { type: 'text/plain', lastModified: 5 });
		result = JSON.stringify(await upload({ nested: [{ file }], again: file }));
	}}
>
	file
</button>

<button id="json" onclick={async () => (result = JSON.stringify(await echo({ a: 'x\ny' })))}>
	json
</button>

<p id="result">{result}</p>
