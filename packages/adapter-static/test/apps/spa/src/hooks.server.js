import { read } from '$app/server';
import banner from './banner.txt?url&no-inline';

/** @type {import('@sveltejs/kit/hooks').Handle} */
export async function handle({ event, resolve }) {
	// only the fallback page has no route. `adapter-static` doesn't support
	// `read` during dev for routes that aren't prerendered
	if (event.route.id !== null) return resolve(event);

	const text = await read(banner).text();

	return resolve(event, {
		transformPageChunk: ({ html }) => html.replace('%banner%', text.trim())
	});
}
