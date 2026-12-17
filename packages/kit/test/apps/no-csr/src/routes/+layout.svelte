<script>
	// Vite deduplicates the CSS bundle with the asset imported via ?url
	import './global.css';
	import url from './global.css?url';
</script>

<slot />
<footer data-stylesheet={url}>footer</footer>
