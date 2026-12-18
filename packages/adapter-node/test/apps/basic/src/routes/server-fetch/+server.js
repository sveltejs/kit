export async function GET({ fetch, url }) {
	return await fetch(/** @type {string} */ (url.searchParams.get('path')));
}
