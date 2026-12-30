/** @type {Array<() => void>} */
const callbacks = [];

/**
 * Waits for a second request, which then settles both, like a batching data loader would
 * @type {import('./$types').RequestHandler}
 */
export function GET(event) {
	return new Promise((resolve) => {
		callbacks.push(() => {
			event.tracing.current.setAttribute('custom.id', event.url.searchParams.get('test_id') ?? '');
			resolve(new Response('ok'));
		});

		if (callbacks.length === 2) {
			for (const callback of callbacks.splice(0)) callback();
		}
	});
}
