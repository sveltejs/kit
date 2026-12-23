/** @type {import('./.svelte-kit/types/$types').LayoutLoad} */
export function load({ params }) {
	params.rest;
	params.slug;
	return { title: 'title' };
}
