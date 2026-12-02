<script>
	import { PUBLIC_VALUE } from '$app/env/public';
	import { asset } from '$app/paths';
	import icon from '../icon.svg?no-inline';
</script>

<h1>the fallback page was rendered</h1>

<b>{PUBLIC_VALUE}</b>

<img src={asset(icon)} alt="imported" />
