<script>
	import { leave, status } from './data.remote.js';
</script>

<p id="query-result">{await status()}</p>

<form {...leave}>
	<button>Leave</button>
</form>
