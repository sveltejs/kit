export const trailingSlash = 'always';
export const entries = () => [{ slug: 'example' }];

/** @type {import('./$types').PageLoad} */
export function load({ params }) {
	return { slug: params.slug };
}
