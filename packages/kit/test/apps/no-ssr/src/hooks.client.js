/** @type {import('@sveltejs/kit/hooks').HandleClientError} */
export function handleError({ error, event }) {
	console.error('handleError', event.url.href, error);
}
