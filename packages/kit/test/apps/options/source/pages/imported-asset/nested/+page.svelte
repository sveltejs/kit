<script>
	import { asset } from '$app/paths';
	import icon from '../../performance/icon.svg';
	import inlined from '../../performance/icon.svg?inline';
</script>

<img id="imported" src={asset(icon)} alt="imported" />
<img id="inlined" src={asset(inlined)} alt="inlined" />
<p id="url">{icon}</p>
