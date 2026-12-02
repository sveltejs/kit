<script>
	import { asset } from '$app/paths';
	import icon from './icon.svg?no-inline';
	import inlined from './icon.svg?inline';
</script>

<img id="imported" src={asset(icon)} alt="imported" />
<img id="inlined" src={asset(inlined)} alt="inlined" />
