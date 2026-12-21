<script>
	import logo from './logo.png?enhanced';

	// see https://github.com/sveltejs/kit/issues/15616
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	const rawImports = import.meta.glob('./image.svelte', { eager: true, query: '?raw' });

	let hydrated = $state(false);
	$effect(() => {
		hydrated = true;
	});

	let width = $state(100);
	let calls = 0;
	function get_image() {
		return { ...logo, img: { ...logo.img, w: width, h: ++calls } };
	}
</script>

<!-- standard image -->
<enhanced:img id="birds" src="./birds.jpg" alt="birds" />

<!-- svg over inline size -->
<enhanced:img id="playwright" src="./playwright-logo.svg" alt="Playwright logo" />

<!-- dynamic image -->
<enhanced:img id="logo" src={logo} alt="Svelte logo" />

<button disabled={!hydrated} onclick={() => (width += 100)}>Resize</button>
<enhanced:img id="computed" src={get_image()} alt="computed" />
