<script>
	import logo from './logo.png?enhanced';

	const bird_images = import.meta.glob('./*.jpg', {
		eager: true,
		import: 'default',
		caseSensitive: false,
		query: { enhanced: true }
	});

	// see https://github.com/sveltejs/kit/issues/15616
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	const rawImports = import.meta.glob('./image.svelte', { eager: true, query: '?raw' });
</script>

<!-- standard image -->
<enhanced:img id="birds" src="./birds.JpG" alt="birds" />

{#each Object.values(bird_images) as image}
	<enhanced:img id="globbed-birds" src={image} alt="globbed birds" />
{/each}

<!-- svg over inline size -->
<enhanced:img id="playwright" src="./playwright-logo.svg" alt="Playwright logo" />

<!-- dynamic image -->
<enhanced:img id="logo" src={logo} alt="Svelte logo" />
