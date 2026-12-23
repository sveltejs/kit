import { redirect } from '@sveltejs/kit';

export const prerender = true;

/** @type {Record<string, string>} */
const locations = {
	query: '/path-target/redirect-query?tab=1',
	hash: '/path-target/redirect-hash#intro',
	origin: 'http://prerender.origin/path-target/redirect-origin'
};

export function entries() {
	return Object.keys(locations).map((slug) => ({ slug }));
}

/** @type {import('@sveltejs/kit').Load} */
export function load({ params }) {
	redirect(307, locations[/** @type {string} */ (params.slug)], { external: true });
}
