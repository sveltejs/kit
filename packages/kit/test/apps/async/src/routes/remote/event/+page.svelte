<script>
	import { get_event, match_path, match_path_prerendered } from './data.remote.ts';

	const results = await get_event();
</script>

<p data-id="results">{results}</p>
<p data-id="matched">{await match_path()}</p>
<p data-id="matched-prerendered">{await match_path_prerendered()}</p>
