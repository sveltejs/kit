export const prerender = true;
export const trailingSlash = 'ignore';

export function entries() {
	return [{ slug: 'a' }];
}

export function load({ params }) {
	return { slug: params.slug };
}
