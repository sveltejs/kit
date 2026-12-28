<script>
	import { get_event, match_url } from './data.remote.ts';

	const results = await get_event();
</script>

<p data-id="results">{results}</p>
<p data-id="matched">{await match_url()}</p>
