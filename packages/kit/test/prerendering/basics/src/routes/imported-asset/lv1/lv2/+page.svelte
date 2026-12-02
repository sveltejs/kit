<script>
	import { asset } from '$app/paths';
	import icon from '../../icon.svg?no-inline';
	import icon_url from '../../icon.svg?url&no-inline';
	import inlined from '../../icon.svg?inline';

	let { data } = $props();

	/** @type {Record<string, string>} */
	const globbed = import.meta.glob('../../*.svg', {
		eager: true,
		import: 'default',
		query: '?no-inline'
	});
</script>

<img id="direct" src={asset(icon)} alt="" />
<img id="url" src={asset(icon_url)} alt="" />
<img id="inlined" src={asset(inlined)} alt="" />
<img id="glob" src={asset(globbed['../../icon.svg'])} alt="" />
<img id="data" src={asset(data.icon)} alt="" />
<img id="srcset" srcset="{asset(icon)} 1x, {asset(icon_url)} 2x" alt="" />
<div id="style" style="background-image: url({asset(icon)})"></div>
<img id="spread" {...{ src: asset(icon) }} alt="" />
<img id="unwrapped" src={icon} alt="" />
